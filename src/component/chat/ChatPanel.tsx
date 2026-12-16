import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type FormEvent, type UIEvent } from "react";
import { useDispatch, useSelector, useStore } from "react-redux";
import type { RootState } from "../../store/Store";
import {
    appendChatMessage,
    beginChatHistoryLoad,
    cancelChatHistoryLoad,
    chatKey,
    excludeKnownMessages,
    finishLoadOlder,
    HISTORY_PAGE_SIZE,
    setChatHistory,
    setLoadingOlder,
    setCurrentChat,
    setCurrentChatType,
    setLoading,
    upsertConversation,
    type ChatKind,
    type ChatMessage
} from "../../store/slice/ChatSlice";
import { chatService } from "../../services/chatService";
import { websocketService } from "../../services/websocket";
import { zegoCallService } from "../../services/zegoCallService";
import FileMessage from "./FileMessage";
import { encodeFileMessage, MAX_FILE_SIZE_MB, parseFileMessage, validateFile } from "../../services/fileMessage";
import { isSupabaseConfigured, uploadChatFile } from "../../services/supabase";
import { useTranslation } from "react-i18next";
import EmojiPicker, {type EmojiClickData} from "emoji-picker-react";
interface SpeechRecognitionResultItem {
    transcript: string;
}
interface SpeechRecognitionResultLike {
    isFinal: boolean;
    length: number;
    [index: number]: SpeechRecognitionResultItem;
}
interface SpeechRecognitionEventLike {
    results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionErrorEventLike {
    error: string;
}
interface SpeechRecognitionLike {
    lang: string;
    continuous: boolean;
    interimResults: boolean;
    maxAlternatives: number;
    onstart: (() => void) | null;
    onend: (() => void) | null;
    onresult: ((event: SpeechRecognitionEventLike) => void) | null;
    onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
    start: () => void;
    stop: () => void;
    abort: () => void;
}
interface SpeechRecognitionWindow extends Window {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
}
const EMPTY_MESSAGES: ChatMessage[] = [];
const MAX_PAGE_SKIPS = 5;

function numericIds(messages: ChatMessage[]): number[] {
    return messages.flatMap((message) => typeof message.id === "number" ? [message.id] : []);
}

function ChatPanel() {
    const dispatch = useDispatch();
    const username = useSelector((state: RootState) => state.auth.username);
    const currentChat = useSelector((state: RootState) => state.chat.currentChat);
    const currentChatType = useSelector((state: RootState) => state.chat.currentChatType);
    const store = useStore<RootState>();
    const paging = useSelector((state: RootState) =>
        currentChat ? state.chat.pagingByChat[chatKey(currentChatType, currentChat)] : undefined
    );
    const storedMessages = useSelector((state: RootState) => currentChat ? state.chat.messagesByChat[chatKey(currentChatType, currentChat)] : undefined);
    const messages = storedMessages ?? EMPTY_MESSAGES;
    const loading = useSelector((state: RootState) => state.chat.loading);
    const { t } = useTranslation();
    const [receiver, setReceiver] = useState("");
    const [messageInput, setMessageInput] = useState("");
    const [checking, setChecking] = useState(false);
    const [sending, setSending] = useState(false);
    const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
    const [uploadingName, setUploadingName] = useState<string | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [error, setError] = useState("");
    const [isOnline, setIsOnline] = useState<boolean | null>(null);
    const [videoCallReady, setVideoCallReady] = useState(false);
    const [videoCallError, setVideoCallError] = useState("");
    const [videoCallStatus, setVideoCallStatus] = useState("");
    const [isVideoCallVisible, setIsVideoCallVisible] = useState(false);
    const [isVideoCallMaximized, setIsVideoCallMaximized] = useState(true);
    const [videoCallPosition, setVideoCallPosition] = useState({x: 24, y: 24});
    const videoCallContainerRef = useRef<HTMLDivElement>(null);
    const videoCallDragOffset = useRef({x: 0, y: 0});
    const [showVoiceDialog, setShowVoiceDialog] = useState(false);
    const [showAttachmentDialog, setShowAttachmentDialog] = useState(false);
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const messagesBoxRef = useRef<HTMLElement>(null);
    const prependAnchorRef = useRef<{ chat: string; height: number; top: number; expectLength: number } | null>(null);
    const [voiceLanguage, setVoiceLanguage] = useState("vi-VN");
    const [voiceText, setVoiceText] = useState("");
    const [voiceInterim, setVoiceInterim] = useState("");
    const [isRecording, setIsRecording] = useState(false);
    const [voiceError, setVoiceError] = useState("");
    const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
    const lastScrollRef = useRef<{ chat: string | null; count: number }>({
        chat: null,
        count: 0
    });
    const [showEmojiPicker, setShowEmojiPicker] = useState(false);
    const handleSelectEmoji = (emojiData: EmojiClickData) => setMessageInput(prev => prev + emojiData.emoji);

    useLayoutEffect(() => {
        const chatId = currentChat ? chatKey(currentChatType, currentChat) : null;
        const anchor = prependAnchorRef.current;
        if (anchor) {
            prependAnchorRef.current = null;
            const box = messagesBoxRef.current;
            if (box && anchor.chat === chatId && messages.length === anchor.expectLength) {
                box.scrollTop = box.scrollHeight - anchor.height + anchor.top;
                lastScrollRef.current = { chat: chatId, count: messages.length };
                return;
            }
        }

        const last = lastScrollRef.current;
        const jump = last.chat !== chatId || last.count === 0;

        messagesEndRef.current?.scrollIntoView({
            behavior: jump ? "auto" : "smooth",
            block: "end"
        });

        lastScrollRef.current = {
            chat: chatId,
            count: messages.length
        };
    }, [messages, currentChat, currentChatType]);
    useEffect(() => {
        if (!username) {
            setVideoCallReady(false);
            return;
        }
        let active = true;
        setVideoCallReady(false);
        setVideoCallError("");
        setVideoCallStatus("");
        setIsVideoCallVisible(false);
        zegoCallService.initialize(
            username, () => videoCallContainerRef.current, {
                onIncomingCallReceived: (callerName) => {
                    if (!active) return;
                    setIsVideoCallVisible(true);
                    setVideoCallStatus(
                        `Cuộc gọi đến từ ${callerName}`
                    );
                },
                onOutgoingCallAccepted: (calleeName) => {
                    if (!active) return;
                    setIsVideoCallVisible(true);
                    setVideoCallStatus(
                        `${calleeName} đã chấp nhận cuộc gọi`
                    );
                },
                onCallEnded: (peerUserID) => {
                    if (!active || !username) return;
                    const now = new Date();
                    const dateTime = now.toLocaleString("vi-VN", {
                        day: "2-digit",
                        month: "2-digit",
                        year: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                        hour12: false
                    });
                    const content = `Đã kết thúc cuộc gọi (${dateTime})`;
                    if (!websocketService.isConnected()) {
                        setVideoCallError(
                            "Cuộc gọi đã kết thúc nhưng không thể gửi thông báo vì WebSocket mất kết nối."
                        );
                        return;
                    }

                    try {
                        chatService.sendPeopleMessage(peerUserID, content);
                        dispatch(appendChatMessage({
                            key: chatKey("people", peerUserID),
                            message: {
                                id: `call-ended-${Date.now()}`,
                                sender: username,
                                receiver: peerUserID,
                                content,
                                time: now.toLocaleTimeString("vi-VN", {
                                    hour: "2-digit",
                                    minute: "2-digit"
                                }),
                                type: 0
                            }
                        }));
                        dispatch(upsertConversation({
                            id: `people-${peerUserID}`,
                            name: peerUserID,
                            type: "people",
                            lastMessageAt: now.toISOString()
                        }));
                        setIsVideoCallVisible(false);
                        setVideoCallStatus("Đã kết thúc cuộc gọi");
                    } catch (error) {
                        console.error("Lỗi gửi thông báo kết thúc cuộc gọi:", error);
                        setVideoCallError(
                            "Không thể gửi thông báo kết thúc cuộc gọi."
                        );
                    }
                },
                onCallInvitationEnded: (reason) => {
                    if (!active) return;
                    setIsVideoCallVisible(false);
                    setVideoCallStatus(
                        `Cuộc gọi đã kết thúc (${reason})`
                    );
                }
            }
        )
            .then(() => {
                if (active) {
                    setVideoCallReady(true);
                }
            })
            .catch((callError: unknown) => {
                if (active) {
                    setVideoCallError(callError instanceof Error ? callError.message : "Không thể khởi tạo Video Call.");
                }
            });
        return () => {
            active = false;
            zegoCallService.destroy();
        };
    }, [username]);
    const handleStartVideoCall = async () => {
        if (!currentChat || currentChatType !== "people" || !videoCallReady) {
            return;
        }
        setVideoCallError("");setIsVideoCallMaximized(true);
        setIsVideoCallVisible(true);
        setVideoCallStatus(`Đang gọi ${currentChat}...`);
        try {
            await zegoCallService.call(currentChat);
        } catch (callError) {
            setIsVideoCallVisible(false);
            setVideoCallStatus("");
            setVideoCallError(
                callError instanceof Error ? callError.message : "Không thể thực hiện cuộc gọi do người dùng đang offline hoặc kêt nối bị từ chối.");
        }
    };
    const handleVideoDragStart = (
        event: React.PointerEvent<HTMLDivElement>
    ) => {
        if (isVideoCallMaximized) return;
        videoCallDragOffset.current = {
            x: event.clientX - videoCallPosition.x,
            y: event.clientY - videoCallPosition.y
        };
        event.currentTarget.setPointerCapture(event.pointerId);
    };
    const handleVideoDragMove = (
        event: React.PointerEvent<HTMLDivElement>
    ) => {
        if (isVideoCallMaximized || !event.currentTarget.hasPointerCapture(event.pointerId)) {
            return;
        }
        const width = event.currentTarget.parentElement?.offsetWidth ?? 0;
        const height = event.currentTarget.parentElement?.offsetHeight ?? 0;
        const x = Math.max(0, Math.min(event.clientX - videoCallDragOffset.current.x, window.innerWidth - width));
        const y = Math.max(0, Math.min(event.clientY - videoCallDragOffset.current.y, window.innerHeight - height));
        setVideoCallPosition({ x, y });
    };
    const handleVideoDragEnd = (
        event: React.PointerEvent<HTMLDivElement>
    ) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
        }
    };
    useEffect(() => {
        setIsOnline(null);
        if (!username || !currentChat || currentChatType !== "people") return;
        let active = true;
        let isChecking = false;

        const checkOnline = async () => {
            if (isChecking) return;
            if (!websocketService.isConnected()) {
                if (active) setIsOnline(null);
                return;
            }
            isChecking = true;
            try {
                const status = await chatService.checkUserOnline(currentChat);
                if (active) {
                    setIsOnline(status);
                }
            } catch {
                if (active) {
                    setIsOnline(null);
                }
            } finally {
                isChecking = false;
            }
        };
        checkOnline();

        const interval = window.setInterval(checkOnline, 3000);

        return () => {
            active = false;
            window.clearInterval(interval);
        };
    }, [username, currentChat, currentChatType]);

    const handleSelectReceiver = async (
        event: FormEvent<HTMLFormElement>
    ) => {
        event.preventDefault();
        const target = receiver.trim();

        if (!target) {
            setError(t("errEnUName"));
            return;
        }

        if (!websocketService.isConnected()) {
            setError(t("errConnWebSK"));
            return;
        }

        setChecking(true);
        setError("");

        try {
            const exists = await chatService.checkUserExist(target);

            if (!exists) {
                setError(t("errAccNotExist"));
                return;
            }

            const key = chatKey("people", target);
            dispatch(setCurrentChatType("people"));
            dispatch(setCurrentChat(target));
            dispatch(setLoading(true));
            dispatch(beginChatHistoryLoad(key));

            try {
                const history = await chatService.getPeopleChatMessages(target, 1);
                dispatch(setChatHistory({ key, messages: history }));
            } catch (loadError) {
                dispatch(cancelChatHistoryLoad(key));
                throw loadError;
            }

        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : t("errNoUserFound")
            );
        } finally {
            dispatch(setLoading(false));
            setChecking(false);
        }
    };

    const deliverMessage = (target: string, kind: ChatKind, content: string): boolean => {
        if (!username) return false;

        if (!websocketService.isConnected()) {
            setError(t("errWSLostConn"));
            return false;
        }

        try {
            setSending(true);
            setError("");

            const isRoom = kind === "room";
            const now = new Date();

            if (isRoom) {
                chatService.sendRoomMessage(target, content);
            } else {
                chatService.sendPeopleMessage(target, content);
            }

            dispatch(appendChatMessage({
                key: chatKey(kind, target),
                message: {
                    id: `local-${Date.now()}`,
                    sender: username,
                    receiver: target,
                    content,
                    time: now.toLocaleTimeString("vi-VN", {
                        hour: "2-digit",
                        minute: "2-digit"
                    }),
                    type: isRoom ? 1 : 0
                }
            }));

            dispatch(upsertConversation({
                id: `${kind}-${target}`,
                name: target,
                type: kind,
                lastMessageAt: now.toISOString()
            }));

            return true;
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : t("errSendMes")
            );
            return false;
        } finally {
            setSending(false);
        }
    };

    const getMainMessageContent = (content: string): string => {
        const separatorIndex = content.lastIndexOf("\n\n");
        if (content.startsWith("↪ ") && separatorIndex !== -1) {
            return content.substring(separatorIndex + 2);
        }
        return content;
    };

    const handleSendMessage = (
        event: FormEvent<HTMLFormElement>
    ) => {
        event.preventDefault();

        const content = messageInput.trim();

        if (!currentChat || !content || !username || sending) return;

        const finalContent = replyingTo
            ? `↪ ${replyingTo.sender}: ${getMainMessageContent(replyingTo.content)}\n\n${content}`
            : content;

        if (deliverMessage(currentChat, currentChatType, finalContent)) {
            setMessageInput("");
            setReplyingTo(null);
        }
    };

       const handleFileSelected = async (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file || !currentChat || !username || sending || uploadingName) return;

        const problem = validateFile(file);
        if (problem) {
            setError(t(
                problem === "empty" ? "errFileEmpty" : problem === "tooLarge" ? "errFileTooLarge" : "errFileBlocked",
                {max: MAX_FILE_SIZE_MB}
            ));
            return;
        }
        if (!websocketService.isConnected()) {
            setError(t("errWSLostConn"));
            return;
        }

        const target = currentChat;
        const kind = currentChatType;

        setError("");
        setUploadingName(file.name);
        try {
            const uploaded = await uploadChatFile(file, kind);
            deliverMessage(target, kind, encodeFileMessage(uploaded));
        } catch (err) {
            setError(err instanceof Error ? err.message : t("errUploadFile"));
        } finally {
            setUploadingName(null);
        }
    };

    const loadOlderMessages = async () => {
        if (!currentChat) return;
        const kind = currentChatType;
        const target = currentChat;
        const key = chatKey(kind, target);

        const current = store.getState().chat.pagingByChat[key];
        if (!current || !current.hasMore || current.loadingOlder) return;
        if (!websocketService.isConnected()) {
            setError(t("errWSLostConn"));
            return;
        }

        const { gen } = current;
        const fromPage = current.nextPage;
        const isStale = () => store.getState().chat.pagingByChat[key]?.gen !== gen;
        dispatch(setLoadingOlder({ key, gen, value: true }));

        try {
            let page = fromPage;
            let fresh: ChatMessage[] = [];
            let hasMore = true;

            for (let attempt = 0; attempt < MAX_PAGE_SKIPS; attempt++) {
                const history = kind === "room"
                    ? await chatService.getRoomChatMessages(target, page)
                    : await chatService.getPeopleChatMessages(target, page);
                if (isStale()) return;

                const belongs = kind === "room"
                    ? history.every((item) => item.type === 1 && item.receiver === target)
                    : history.every((item) => item.sender === target || item.receiver === target);
                if (!belongs) throw new Error("Lịch sử trả về không khớp cuộc trò chuyện.");

                hasMore = history.length >= HISTORY_PAGE_SIZE;
                page += 1;
                fresh = excludeKnownMessages(store.getState().chat.messagesByChat[key] ?? [], history);
                if (fresh.length > 0 || !hasMore) break;
            }
            const loadedIds = numericIds(store.getState().chat.messagesByChat[key] ?? []);
            const freshIds = numericIds(fresh);
            if (loadedIds.length > 0 && freshIds.length > 0 && Math.max(...freshIds) > Math.min(...loadedIds)) {
                console.warn("Trang lịch sử cũ hơn lại chứa tin mới hơn: server không trả trang 1 là tin mới nhất, bỏ qua.");
                fresh = [];
                hasMore = false;
            }

            if (isStale()) return;
            const box = messagesBoxRef.current;
            if (box && fresh.length > 0) {
                prependAnchorRef.current = {
                    chat: key,
                    height: box.scrollHeight,
                    top: box.scrollTop,
                    expectLength: (store.getState().chat.messagesByChat[key]?.length ?? 0) + fresh.length
                };
            }
            dispatch(finishLoadOlder({ key, gen, fromPage, messages: fresh, nextPage: page, hasMore }));
        } catch (err) {
            if (isStale()) return;
            console.warn("Không tải được tin nhắn cũ:", err);
            dispatch(setLoadingOlder({ key, gen, value: false }));
            setError(t("errLoadOlder"));
        }
    };

    const handleMessagesScroll = (event: UIEvent<HTMLElement>) => {
        if (event.currentTarget.scrollTop < 120) loadOlderMessages();
    };

    const handleMediaLoad = () => {
        const end = messagesEndRef.current;
        const box = end?.parentElement;
        if (!end || !box) return;
        if (box.scrollHeight - box.scrollTop - box.clientHeight < 600) {
            end.scrollIntoView({behavior: "auto", block: "end"});
        }
    };

    const renderMessageContent = (content: string) => {
        const file = parseFileMessage(content);
        return file ? <FileMessage info={file} onMediaLoad={handleMediaLoad}/> : content;
    };

    const handleOpenVoiceDialog = () => {
        setShowAttachmentDialog(false);
        setVoiceText("");
        setVoiceInterim("");
        setVoiceError("");
        setShowVoiceDialog(true);
    };
    const handleOpenFileDialog = () => {
        setShowAttachmentDialog(false);
        fileInputRef.current?.click();
    };
    const handleOpenFunc = () => {
        setShowEmojiPicker(false);
        setShowAttachmentDialog(prev => !prev);
    };
    const handleStartRecording = () => {
        const speechWindow = window as SpeechRecognitionWindow;
        const SpeechRecognitionAPI = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
        if (!SpeechRecognitionAPI) {
            setVoiceError(t("errChromeNotSupVoice"));
            return;
        }
        if (recognitionRef.current) {
            return;
        }
        setVoiceText("");
        setVoiceInterim("");
        setVoiceError("");
        const recognition = new SpeechRecognitionAPI();
        recognition.lang = voiceLanguage;
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;
        recognition.onstart = () => {
            setIsRecording(true);
        };
        recognition.onresult = (event) => {
            let finalTranscript = "";
            let interimTranscript = "";
            for (let i = 0; i < event.results.length; i++) {
                const transcript = event.results[i][0].transcript;
                if (event.results[i].isFinal) {
                    finalTranscript += transcript + " ";
                } else {
                    interimTranscript += transcript;
                }
            }
            setVoiceText(finalTranscript.trim());
            setVoiceInterim(interimTranscript.trim());
        };
        recognition.onerror = (event) => {
            const errorMessages: Record<string, string> = {
                "not-allowed": t("errVoiceNotAllowed"),
                "service-not-allowed": t("errVoiceServiceNotAllowed"),
                "audio-capture": t("errVoiceAudioCapture"),
                "no-speech": t("errVoiceNoSpeech"),
                "network": t("errVoiceNetwork"),
                "language-not-supported": t("errVoiceLanguageNotSupported")
            };
            setVoiceError(
                errorMessages[event.error] || t("errVoiceGeneric")
            );
            setIsRecording(false);
        };
        recognition.onend = () => {
            setIsRecording(false);
            recognitionRef.current = null;
        };
        recognitionRef.current = recognition;
        try {
            recognition.start();
        } catch {
            recognitionRef.current = null;
            setIsRecording(false);
            setVoiceError(t("errVoiceStart"));
        }
    };
    const handleStopRecording = () => {
        recognitionRef.current?.stop();
    };

    const handleCancelVoice = () => {
        recognitionRef.current?.abort();
        recognitionRef.current = null;

        setIsRecording(false);
        setShowVoiceDialog(false);
        setVoiceText("");
        setVoiceInterim("");
        setVoiceError("");
    };

    const handleInsertVoiceText = () => {
        const content = voiceText.trim();

        if (!content) return;

        setMessageInput(prev => {
            return prev.trim()
                ? `${prev.trim()} ${content}`
                : content;
        });

        handleCancelVoice();
    };
    useEffect(() => {
        return () => {
            recognitionRef.current?.abort();
            recognitionRef.current = null;
        };
    }, []);
    return (
        <main className="chat-main">
            <header className="chat-header">
                <div>
                    <h3>{currentChat || t("nonSelect")}</h3>

                    {currentChat && (
                        <span className={`online-status ${
                            isOnline === true
                                ? "online"
                                : isOnline === false
                                    ? "offline"
                                    : ""
                        }`}>
                            {isOnline === true
                                ? t("online")
                                : isOnline === false
                                    ? "● " + t("offline")
                                    : "● " + t("unknownStatus")}
                        </span>
                    )}
                </div>
                <div className="videoCall-container">
                    {currentChat && currentChatType === "people" && (
                        <button type="button" className="video-call-button" onClick={handleStartVideoCall}
                                disabled={!videoCallReady} title={videoCallReady ? `Gọi video cho ${currentChat}` : "Đang kết nối dịch vụ Video Call"}
                                aria-label={`Gọi video cho ${currentChat}`}>
                            <i className="fa-solid fa-video" aria-hidden="true"></i>
                        </button>
                    )}
                </div>
            </header>
            {videoCallError && (
                <div className="chat-alert chat-alert-error">{videoCallError}</div>
            )}
            {videoCallStatus && (
                <div key={videoCallStatus} className="video-call-status" role="status">
                    {videoCallStatus}
                </div>
            )}
            <div
                className={`zego-call-window ${isVideoCallMaximized ? "is-maximized" : "is-floating"}`}
                hidden={!isVideoCallVisible}
                style={
                    isVideoCallMaximized ? undefined : {
                        left: `${videoCallPosition.x}px`, top: `${videoCallPosition.y}px`
                    }
                }>
                <div className="zego-call-dragbar" onPointerDown={handleVideoDragStart} onPointerMove={handleVideoDragMove}
                    onPointerUp={handleVideoDragEnd} onPointerCancel={handleVideoDragEnd}>
                    <span>Cuộc gọi video</span>
                    <div className="zego-call-window-actions" onPointerDown={(event) => event.stopPropagation()}>
                        <button type="button" title={isVideoCallMaximized ? "Thu nhỏ cửa sổ" : "Phóng to toàn màn hình"}
                            onClick={() => {setIsVideoCallMaximized(prev => !prev);}}>
                            <i className={`fa-solid ${isVideoCallMaximized ? "fa-window-restore" : "fa-expand"}`}/>
                        </button>
                    </div>
                </div>
                <div ref={videoCallContainerRef} className="zego-call-container"
                />
            </div>
            {error && (
                <div className="chat-alert chat-alert-error">{error}</div>
            )}

            <section className="chat-messages" ref={messagesBoxRef} onScroll={handleMessagesScroll}>
                {!currentChat ? (
                    <p>{t("plsSelect")}</p>
                ) : storedMessages === undefined && loading ? (
                    <p>{t("loadingMes")}...</p>
                ) : messages.length === 0 ? (
                    <p>{t("noMes")}</p>
                ) : (
                    <>
                    {paging?.hasMore && (
                        <div className="load-older">
                            {paging.loadingOlder ? (
                                <>
                                    <span className="spinner-border spinner-border-sm" aria-hidden="true"></span>
                                    {t("loadingOlder")}
                                </>
                            ) : (
                                <button type="button" className="btn btn-sm btn-link" onClick={loadOlderMessages}>
                                    {t("loadOlder")}
                                </button>
                            )}
                        </div>
                    )}
                        {messages.map((message, index) => {
                            const isReply = message.content.startsWith("↪ ");
                            const separatorIndex = message.content.lastIndexOf("\n\n");
                            const quotedContent = isReply && separatorIndex !== -1 ? message.content.substring(0, separatorIndex) : "";
                            const mainContent = isReply && separatorIndex !== -1 ? message.content.substring(separatorIndex + 2) : message.content;
                            const colonIndex = quotedContent.indexOf(":");

                            return (
                                <div key={`${index}-${message.id ?? ""}`}
                                    className={`message-row ${message.sender === username ? "message-mine" : "message-theirs"}`}>
                                    {quotedContent && (
                                        <div className="message-reply-quote">
                                            <strong>{quotedContent.substring(0, colonIndex)}</strong>
                                            <p>{quotedContent.substring(colonIndex + 1).trim()}</p>
                                        </div>
                                    )}

                                    <div className="message-bubble">
                                        <div className="message-content">
                                            {renderMessageContent(mainContent)}
                                        </div>

                                        {message.time && (
                                            <div className="message-time">{message.time}</div>
                                        )}

                                        <button type="button" className="reply-button" onClick={() => setReplyingTo(message)}>
                                            <i className="fa-solid fa-reply"></i> Trả lời
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </>
                )}
                <div ref={messagesEndRef} />
            </section>

            {uploadingName && (
                <div className="chat-alert upload-status" role="status">
                    {t("uploadingFile", {name: uploadingName})}
                </div>
            )}
            {currentChat && (
                <div className="message-input-area">
                    {showEmojiPicker && (
                        <EmojiPicker onEmojiClick={handleSelectEmoji} height={350} width={300}/>)}
                    {replyingTo && (
                        <div className="reply-preview">
                            <div>
                                <strong>Đang trả lời {replyingTo.sender}</strong>
                                <p>{replyingTo.content}</p>
                            </div>

                            <button type="button" onClick={() => setReplyingTo(null)} aria-label="Hủy trả lời">
                                <i className="fa-solid fa-xmark"></i>
                            </button>
                        </div>
                    )}

                    <form className="message-input-form" onSubmit={handleSendMessage}>
                        <button type="button" className={`open-func ${showAttachmentDialog ? "active" : ""}`} onClick={handleOpenFunc} aria-label="Mở tiện ích" aria-expanded={showAttachmentDialog}>
                            <i className="fa-solid fa-plus"></i>
                        </button>
                        <button type="button" onClick={() => {setShowAttachmentDialog(false);
                            setShowEmojiPicker(prev => !prev);}} aria-label="Mở Emoji">
                            <i className="fa-regular fa-face-smile"></i>
                        </button>
                        <input value={messageInput} onChange={(e) => setMessageInput(e.target.value)} placeholder={t("enterMes")} disabled={sending}/>
                        <input ref={fileInputRef} type="file" hidden onChange={handleFileSelected}/>
                        <button type="submit" disabled={!messageInput.trim() || sending}>
                            <i className="fa-solid fa-paper-plane"></i>
                        </button>
                    </form>
                </div>
            )}
            {showAttachmentDialog && (
                <div className="attachment-dialog-overlay" onMouseDown={(event) => {
                        if (event.target === event.currentTarget) {
                            setShowAttachmentDialog(false);
                        }
                    }}>
                    <div className="attachment-dialog" role="dialog" aria-label="Tiện ích tin nhắn">
                        <button type="button" className="attachment-dialog-item" onClick={handleOpenFileDialog}
                            disabled={sending || uploadingName !== null || !isSupabaseConfigured}
                            title={!isSupabaseConfigured ? t("errSupabaseNotConfigured") : ""}>
                            <span className="attachment-dialog-icon file-icon">
                                {uploadingName !== null ? (
                                    <span className="spinner-border spinner-border-sm" aria-hidden="true"></span>
                                ) : (
                                    <i className="fa-solid fa-paperclip"></i>
                                )}
                            </span>
                            <span className="attachment-dialog-content">
                                <span>Thêm tệp</span>
                                <small>Tải lên từ máy tính</small>
                            </span>
                        </button>
                        <button type="button" className="attachment-dialog-item" onClick={handleOpenVoiceDialog} disabled={sending}>
                            <span className="attachment-dialog-icon voice-icon">
                                <i className="fa-solid fa-microphone"></i>
                            </span>
                            <span className="attachment-dialog-content">
                                <span>Ghi âm</span>
                                <small>Chuyển giọng nói thành văn bản</small>
                            </span>
                        </button>
                    </div>
                </div>
            )}
            {showVoiceDialog && (
                <div className="voice-dialog-overlay" onMouseDown={(event) => {
                    if (event.target === event.currentTarget) {
                        handleCancelVoice();
                    }
                }}>
                    <div className="voice-dialog" role="dialog" aria-modal="true" aria-labelledby="voice-dialog-title">
                        <div className="voice-dialog-header">
                            <h4 id="voice-dialog-title">{t("recMes")}</h4>
                            <button type="button" className="voice-dialog-close" aria-label="Đóng" onClick={handleCancelVoice}>
                                <i className="fa-solid fa-xmark"></i>
                            </button>
                        </div>
                        <div className="voice-dialog-body">
                            <div className={`voice-microphone ${isRecording ? "recording" : ""}`}>
                                <i className="fa-solid fa-microphone"></i>
                            </div>
                            <h5>
                                {isRecording ? t("listening") : ""}
                            </h5>
                            <div className="voice-language">
                                <label htmlFor="voice-language">{t("language")}</label>
                                <select id="voice-language" className="form-select" value={voiceLanguage}
                                    onChange={(event) => setVoiceLanguage(event.target.value)}
                                    disabled={isRecording}>
                                    <option value="vi-VN">{t("vietnamese")}</option>
                                    <option value="en-US">{t("english")}</option>
                                </select>
                            </div>
                            <div className="voice-transcript">
                                {voiceText || voiceInterim ? (
                                    <>
                                        <span>{voiceText}</span>
                                        {voiceInterim && (
                                            <span className="voice-interim">
                                                {voiceText ? " " : ""}{voiceInterim}
                                            </span>
                                        )}
                                    </>
                                ) : (
                                    <span className="voice-placeholder">
                                        {isRecording ? t("voicePlaceholderRecording") : t("voicePlaceholderIdle")}
                                    </span>
                                )}
                            </div>
                            {voiceError && (
                                <div className="voice-error">
                                    {voiceError}
                                </div>
                            )}
                        </div>
                        <div className="voice-dialog-footer">
                            {!isRecording ? (
                                <button type="button" className="voice-start-button" onClick={handleStartRecording}>
                                    <i className="fa-solid fa-microphone me-1"></i>
                                    {t("start")}
                                </button>
                            ) : (
                                <button type="button" className="voice-stop-button" onClick={handleStopRecording}>
                                    <i className="fa-solid fa-stop me-1"></i>
                                    {t("stop")}
                                </button>
                            )}
                            <button type="button" className="voice-insert-button rounded-circle" onClick={handleInsertVoiceText} disabled={isRecording || !voiceText.trim()}>
                                <i className="fa-solid fa-arrow-right-long"></i>
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </main>
    );
}
export default ChatPanel;