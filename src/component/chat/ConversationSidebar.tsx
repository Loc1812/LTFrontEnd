import {useState, useEffect, useRef, useCallback, type ChangeEvent, type KeyboardEvent} from "react";
import {useDispatch, useSelector, useStore} from "react-redux";
import ConversationItem, {type ConversationType} from "./ConversationItem";
import CreateRoomModal from "./CreateRoom";
import SearchUserModal, {type SearchUserResult} from "./SearchUser";
import {chatService} from "../../services/chatService";
import {websocketService} from "../../services/websocket";
import SettingDialog from "./SettingDialog";
import { useTranslation } from "react-i18next";
import i18n from "../../i18n";
import {
    appendChatMessage,
    beginChatHistoryLoad,
    cancelChatHistoryLoad,
    chatKey,
    clearAllMessages,
    mergeConversations,
    setChatHistory,
    setCurrentChat,
    setCurrentChatType,
    setLoading,
    upsertConversation,
    removeConversation
} from "../../store/slice/ChatSlice";
import type {RootState} from "../../store/Store";

type ConversationFilter = "all" | ConversationType;

interface Props {
    username: string | null;
    loading: boolean;
    error: string;
    onLogout: () => void;
}

function toSearchErrorText(error: unknown): string {
    const text = error instanceof Error ? error.message.trim() : "";
    if (!text) return i18n.t("errCannotFind");
    if (/timeout$/i.test(text)) return i18n.t("errSvNotResp");
    return text;
}

function toListErrorText(error: unknown): string {
    const t = i18n.t.bind(i18n);
    const text = error instanceof Error ? error.message.trim() : "";
    if (!text) return i18n.t("errLoadListConv");
    if (/timeout$/i.test(text)) return i18n.t("errLoadListConvSvNotRes");
    return text;
}

function ConversationSidebar({username, loading, error, onLogout}: Props) {
    const dispatch = useDispatch();
    const store = useStore<RootState>();
    const [keyword, setKeyword] = useState("");
    const [searching, setSearching] = useState(false);
    const [searchError, setSearchError] = useState("");
    const [searchNotice, setSearchNotice] = useState("");
    const [leavingRoom, setLeavingRoom] = useState<string | null>(null);
    const [searchResult, setSearchResult] = useState<SearchUserResult | null>(null);
    const [groupMode, setGroupMode] = useState(false);
    const conversations = useSelector((state: RootState) => state.chat.conversations);
    const [filter, setFilter] = useState<ConversationFilter>("all");
    const visibleConversations = filter === "all"
        ? conversations
        : conversations.filter((conversation) => conversation.type === filter);
    const revealType = (type: ConversationType) => {
        setFilter((current) => (current === "all" || current === type ? current : "all"));
    };
    const reLoginCode = useSelector((state: RootState) => state.auth.reLoginCode);
    const [listLoading, setListLoading] = useState(true);
    const [listError, setListError] = useState("");
    const loadSeq = useRef(0);
    const selectSeq = useRef(0);
    const historyRequests = useRef(new Map<string, Promise<void>>());
    const historyEpoch = useRef(0);
    const historyQueue = useRef<Promise<unknown>>(Promise.resolve());
    const openPeopleChatRef = useRef<(target: string) => Promise<void>>(async () => {});
    const openRoomChatRef = useRef<(target: string) => Promise<void>>(async () => {});
    const [showCreateRoom, setShowCreateRoom] = useState(false);
    const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
    const [showFrame, setShowFrame] = useState(false);
    const [showSetting, setShowSetting] = useState(false);
    const settingRef = useRef<HTMLDivElement>(null);
    const { t } = useTranslation();
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (settingRef.current && !settingRef.current.contains(event.target as Node)) {
                setShowFrame(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => {
            document.removeEventListener("mousedown", handleClickOutside);
        };
    }, []);
    const loadConversations = useCallback(async () => {
        const seq = ++loadSeq.current;
        setListLoading(true);
        setListError("");
        if (!websocketService.isConnected()) return;

        try {
            const list = await chatService.getUserList();
            if (seq !== loadSeq.current) return;
            dispatch(mergeConversations(list));
        } catch (err) {
            if (seq !== loadSeq.current) return;
            setListError(toListErrorText(err));
        } finally {
            if (seq === loadSeq.current) setListLoading(false);
        }
    }, [dispatch]);
    useEffect(() => {
        if (!username || !reLoginCode) return;
        loadConversations();
        return () => {
            loadSeq.current++;
        };
    }, [username, reLoginCode, loadConversations]);
    useEffect(() => {
        if (!username) return;
        return chatService.subscribeMessages((message) => {
            const now = new Date().toISOString();

            if (message.type === 1) {
                const roomName = message.receiver;
                if (message.sender !== username) {
                    dispatch(appendChatMessage({
                        key: chatKey("room", roomName),
                        message
                    }));
                }
                dispatch(upsertConversation({
                    id: `room-${roomName}`,
                    name: roomName,
                    type: "room",
                    lastMessageAt: now
                }));
                return;
            }

            if (
                message.receiver === username &&
                message.sender !== username
            ) {
                dispatch(appendChatMessage({
                    key: chatKey("people", message.sender),
                    message
                }));
                dispatch(upsertConversation({
                    id: `people-${message.sender}`,
                    name: message.sender,
                    type: "people",
                    lastMessageAt: now
                }));
            } else if (message.sender !== username) {
                dispatch(upsertConversation({
                    id: `people-${message.sender}`,
                    name: message.sender,
                    type: "people",
                    lastMessageAt: now
                }));
            }
        });
    }, [username, dispatch]);

    const loadPeopleHistory = (target: string): Promise<void> => {
        const key = chatKey("people", target);
        const running = historyRequests.current.get(key);
        if (running) return running;

        const epoch = historyEpoch.current;
        dispatch(beginChatHistoryLoad(key));
        const request: Promise<void> = historyQueue.current
            .then(() => chatService.getPeopleChatMessages(target, 1))
            .then((history) => {
                if (!history.every((item) => item.sender === target || item.receiver === target)) {
                    throw new Error("Phản hồi lịch sử không khớp cuộc trò chuyện.");
                }
                if (epoch === historyEpoch.current) dispatch(setChatHistory({key, messages: history}));
            })
            .catch((err) => {
                if (epoch === historyEpoch.current) dispatch(cancelChatHistoryLoad(key));
                throw err;
            })
            .finally(() => {
                if (historyRequests.current.get(key) === request) historyRequests.current.delete(key);
            });
        historyRequests.current.set(key, request);
        historyQueue.current = request.catch(() => undefined);
        return request;
    };

    const loadRoomHistory = (target: string): Promise<void> => {
        const key = chatKey("room", target);
        const running = historyRequests.current.get(key);
        if (running) return running;

        const epoch = historyEpoch.current;
        dispatch(beginChatHistoryLoad(key));
        const request: Promise<void> = historyQueue.current
            .then(() => chatService.getRoomChatMessages(target, 1))
            .then((history) => {
                if (!history.every(
                    (item) => item.type === 1 && item.receiver === target
                )) {
                    throw new Error("Phản hồi lịch sử phòng không hợp lệ.");
                }
                if (epoch === historyEpoch.current) {
                    dispatch(setChatHistory({ key, messages: history }));
                }
            })
            .catch((err) => {
                if (epoch === historyEpoch.current) {
                    dispatch(cancelChatHistoryLoad(key));
                }
                throw err;
            })
            .finally(() => {
                if (historyRequests.current.get(key) === request) {
                    historyRequests.current.delete(key);
                }
            });
        historyRequests.current.set(key, request);
        historyQueue.current = request.catch(() => undefined);
        return request;
    };

    const openPeopleChat = async (target: string) => {
        const stored = store.getState().chat.pagingByChat[chatKey("people", target)] !== undefined;
        if (!stored && !websocketService.isConnected()) {
            setSearchError(t("errConnWebSK"));
            return;
        }
        const seq = ++selectSeq.current;

        setSearchError("");
        dispatch(setCurrentChatType("people"));
        dispatch(setCurrentChat(target));
        if (stored) {
            dispatch(setLoading(false));
            return;
        }

        dispatch(setLoading(true));
        try {
            await loadPeopleHistory(target);
        } catch (err) {
            if (seq === selectSeq.current) {
                setSearchError(toSearchErrorText(err));
            }
        } finally {
            if (seq === selectSeq.current) {
                dispatch(setLoading(false));
            }
        }
    };

    const openRoomChat = async (target: string) => {
        const key = chatKey("room", target);
        const stored = store.getState().chat.pagingByChat[key] !== undefined;
        if (!stored && !websocketService.isConnected()) {
            setSearchError(t("errConnWebSK"));
            return;
        }
        const seq = ++selectSeq.current;

        setSearchError("");
        dispatch(setCurrentChatType("room"));
        dispatch(setCurrentChat(target));
        if (stored) {
            dispatch(setLoading(false));
            return;
        }
        dispatch(setLoading(true));
        try {
            await loadRoomHistory(target);
        } catch (err) {
            if (seq === selectSeq.current) {
                setSearchError(toSearchErrorText(err));
            }
        } finally {
            if (seq === selectSeq.current) {
                dispatch(setLoading(false));
            }
        }
    };

    useEffect(() => {
        openPeopleChatRef.current = openPeopleChat;
        openRoomChatRef.current = openRoomChat;
    });
    useEffect(() => {
        if (!username || !reLoginCode) return;
        historyEpoch.current++;
        historyRequests.current.clear();
        historyQueue.current = Promise.resolve();
        chatService.resetSerialQueues();
        dispatch(clearAllMessages());

        const state = store.getState().chat;
        const current = state.currentChat;
        const currentType = state.currentChatType;

        if (current) {
            if (currentType === "room") {
                openRoomChatRef.current(current);
            } else {
                openPeopleChatRef.current(current);
            }
        }
    }, [username, reLoginCode, dispatch, store]);

    const handleSelectConversation = async (conversation: typeof conversations[number]) => {
        if (conversation.type === "people") {
            await openPeopleChat(conversation.name);
            return;
        }
        await openRoomChat(conversation.name);
    };

    const handleRoomCreated = (roomName: string) => {
        dispatch(upsertConversation({
            id: `room-${roomName}`,
            name: roomName,
            type: "room",
            lastMessageAt: new Date().toISOString()
        }));
        revealType("room");
        setShowCreateRoom(false);
    };

    const handleJoinRoom = async (roomName: string) => {
        setSearching(true);
        setSearchError("");
        setSearchNotice("");
        try {
            const joinedName = await chatService.joinRoom(roomName);
            dispatch(upsertConversation({
                id: `room-${joinedName}`,
                name: joinedName,
                type: "room",
                lastMessageAt: new Date().toISOString()
            }));
            revealType("room");
            setKeyword("");
            setSearchNotice(`${t("joinedRoom")} "${joinedName}".`);
        } catch (err) {
            const text = err instanceof Error ? err.message : "";
            setSearchError(/room not found/i.test(text)
                ? `${t("roomNotFound")} "${roomName}".`
                : toSearchErrorText(err));
        } finally {
            setSearching(false);
        }
    };

    const handleLeaveRoom = async (roomName: string) => {
        if (leavingRoom) return;
        if (!websocketService.isConnected()) {
            setSearchError(t("errConnWebSK"));
            setSearchNotice("");
            return;
        }
        const confirmed = window.confirm(`Bạn có chắc chắn muốn rời phòng "${roomName}" không?`);
        if (!confirmed) return;

        setLeavingRoom(roomName);
        setSearchError("");
        setSearchNotice("");

        try {
            await chatService.leaveRoom(roomName);
            dispatch(removeConversation({
                type: "room",
                name: roomName
            }));
            setSearchNotice(`Đã rời phòng "${roomName}".`);
        } catch (err) {
            setSearchError("Bạn là chủ phòng hoặc không thể rời phòng");
        } finally {
            setLeavingRoom(null);
        }
    };

    const handleSearch = async () => {
        const target = keyword.trim();
        if (!target || searching) return;

        if (!websocketService.isConnected()) {
            setSearchError(t("errConnWebSK"));
            setSearchNotice("");
            return;
        }
        if (groupMode) {
            await handleJoinRoom(target);
            return;
        }
        setSearching(true);
        setSearchError("");
        setSearchNotice("");
        try {
            const exists = await chatService.checkUserExist(target);
            if (!exists) {
                setSearchError(`${t("errNoUserFound")} "${target}".`);
                return;
            }

            let online: boolean | null = null;
            try {
                online = await chatService.checkUserOnline(target);
            } catch {
                online = null;
            }
            setSearchResult({name: target, online});
        } catch (err) {
            setSearchError(toSearchErrorText(err));
        } finally {
            setSearching(false);
        }
    };
    const handleStartChat = async (target: string) => {
        setSearchResult(null);
        revealType("people");
        dispatch(upsertConversation({
            id: `people-${target}`,
            name: target,
            type: "people",
            lastMessageAt: new Date().toISOString()
        }));
        await openPeopleChat(target);
    };

    return (
        <>
            <aside className="chat-sidebar">
                <div className="sb-search">
                    <div className="input-group input-group-sm">
                    <span className="input-group-text border-end-0">
                        <i className="fa-solid fa-magnifying-glass text-secondary" aria-hidden="true"></i>
                    </span>
                        <input type="text" className="form-control border-start-0"
                               placeholder={groupMode ? t("findRoom") : t("search")}
                               aria-label={groupMode ? t("findRoom") : t("search")} value={keyword}
                               onChange={(event: ChangeEvent<HTMLInputElement>) => {
                                   setKeyword(event.target.value);
                                   if (searchError) setSearchError("");
                                   if (searchNotice) setSearchNotice("");
                               }}
                               onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                                   if (event.key === "Enter") handleSearch();
                               }}/>
                    </div>
                    {searchError && <div className="text-danger small mt-1" role="alert">{searchError}</div>}
                    {searchNotice && <div className="text-success small mt-1" role="status">{searchNotice}</div>}
                </div>

                <div className="sb-tabs d-flex align-items-center gap-2">
                    <div className="form-check mb-0 ms-2 me-auto text-nowrap">
                        <input className="form-check-input" type="checkbox" id="sb-group-mode" checked={groupMode}
                               onChange={(event: ChangeEvent<HTMLInputElement>) => setGroupMode(event.target.checked)}/>
                        <label className="form-check-label" htmlFor="sb-group-mode">{t("room")}</label>
                    </div>
                    <button type="button" className="btn btn-sm btn-outline-secondary"
                            onClick={() => setShowCreateRoom(true)}>
                        <i className="fa-solid fa-plus me-1" aria-hidden="true"></i>
                        {t("createRoom")}
                    </button>
                    <button type="button" className="btn btn-sm btn-primary" aria-label="Tìm"
                            disabled={keyword.trim() === "" || searching} onClick={handleSearch}>
                        {searching
                            ? <span className="spinner-border spinner-border-sm" aria-hidden="true"></span>
                            : <i className="fa-solid fa-arrow-right" aria-hidden="true"></i>}
                    </button>
                </div>

                <div className="sb-filter" role="group" aria-label={t("filterConversations")}>
                    {([["all", t("all")], ["people", t("people")], ["room", t("room")]] as [ConversationFilter, string][]).map(([key, label]) => (
                        <button key={key} type="button" className={`sb-filter__btn${filter === key ? " is-active" : ""}`}
                                aria-pressed={filter === key} onClick={() => setFilter(key)}>
                            {label}
                        </button>))}
                </div>

                <div className="sb-list rounded-3">
                    {listError && (
                        <div className="alert alert-warning py-1 px-2 mb-2 small d-flex align-items-center justify-content-between gap-2"
                             role="alert">
                            <span>{listError}</span>
                            <button type="button" className="btn btn-sm btn-outline-secondary text-nowrap"
                                    onClick={loadConversations}>{t("tryAgain")}
                            </button>
                        </div>)}
                    {listLoading && conversations.length === 0 && (
                        <div className="text-center text-secondary small py-3" role="status">
                            <span className="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>
                            {t("loading")}...
                        </div>)}
                    {!listLoading && !listError && conversations.length === 0 && (
                        <div className="text-center text-secondary small py-3">{t("noConv")}</div>)}
                    {!listLoading && !listError && conversations.length > 0 && visibleConversations.length === 0 && (
                        <div className="text-center text-secondary small py-3">
                            {filter === "people" ? t("noPeople") : t("noRoom")}
                        </div>)}
                    {visibleConversations.map((conversation) => (
                        <div key={conversation.id} className="conversation-clickable"
                             onClick={() => handleSelectConversation(conversation)}>
                            <ConversationItem
                                conversation={conversation}
                                onLeaveRoom={handleLeaveRoom}/>
                        </div>
                    ))}
                </div>

                <div className="sb-footer">
                    <div className="setting_cont" ref={settingRef}>
                        <button type="button" className={`setting_btn ${showFrame ? "active" : ""}`}
                                onClick={() => setShowFrame(prev => !prev)}>
                            <i className="fa-solid fa-gear"></i>
                        </button>
                        {showFrame && (
                            <div className="setting_frame">
                                <button type="button" className="setting_option" onClick={() => setShowSetting(true)}>
                                    <span>{t("setting")}</span>
                                </button>
                                <button type="button" className="btn btn-sm btn-danger" onClick={() => {
                                    setShowFrame(false);
                                    setShowLogoutConfirm(true);
                                }} disabled={loading}>
                                    <i className="fa-solid fa-right-from-bracket me-1"></i>
                                    <span> {t("logout")}</span>
                                </button>
                            </div>
                        )}
                    </div>
                    {error && (
                        <div className="alert alert-warning py-1 px-2 mb-2">
                            {error}
                        </div>
                    )}
                    <div className="d-flex align-items-center justify-content-between">
                    <span className="text-truncate">
                        {t("hello")}, <b>{username}</b>
                    </span>
                    </div>
                </div>
                {showCreateRoom && (
                    <CreateRoomModal onClose={() => setShowCreateRoom(false)} onCreated={handleRoomCreated}/>)}
                {showSetting && (
                    <SettingDialog onClose={() => setShowSetting(false)} />
                )}
                {searchResult && (
                    <SearchUserModal user={searchResult} onClose={() => setSearchResult(null)}
                                     onMessage={handleStartChat}/>)}
            </aside>
            {loading && (
                <div className="loading_overlay">
                    <div className="loading_box">
                        <div className="loading_spinner"></div>
                        <span>{t("processing")}</span>
                    </div>
                </div>
            )}
            {showLogoutConfirm && (
                <div className="setting_overlay" onClick={() => setShowLogoutConfirm(false)}>
                    <div className="setting_dialog logout-form" onClick={(event) => event.stopPropagation()}>
                        <div className="setting_header">
                            <h2>{t("logout")}</h2>
                            <button type="button" className="logout_close" onClick={() => setShowLogoutConfirm(false)}>
                                <i className="fa-solid fa-xmark"></i>
                            </button>
                        </div>
                        <div className="setting_body">
                            <p className="mb-4">
                                {t("confirmLogout")}
                            </p>
                            <div className="d-flex justify-content-end gap-2">
                                <button type="button" className="btn btn-sm btn-outline-secondary"
                                        onClick={() => setShowLogoutConfirm(false)}>
                                    {t("cancel")}
                                </button>
                                <button type="button" className="btn btn-sm btn-danger" onClick={() => {
                                    setShowLogoutConfirm(false);
                                    onLogout();
                                }}>
                                    <i className="fa-solid fa-right-from-bracket me-1"></i>
                                    {t("logout")}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}

export default ConversationSidebar;