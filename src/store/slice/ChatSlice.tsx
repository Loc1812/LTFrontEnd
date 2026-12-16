import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { Conversation } from "../../component/chat/ConversationItem";
import { logout } from "./AuthSlice";

export interface ChatMessage {
    id?: number | string;
    sender: string;
    receiver: string;
    content: string;
    time?: string;
    type: number;
}

export type ChatKind = "people" | "room";
export const chatKey = (kind: ChatKind, name: string): string => `${kind}-${name}`;

export const HISTORY_PAGE_SIZE = 50;

export interface ChatPaging {
    nextPage: number;
    hasMore: boolean;
    loadingOlder: boolean;
    gen: number;
}

export function excludeKnownMessages(existing: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
    const known = new Set<number>();
    for (const message of existing) {
        if (typeof message.id === "number") known.add(message.id);
    }
    return incoming.filter((message) => typeof message.id !== "number" || !known.has(message.id));
}

interface ChatState {
    messagesByChat: Record<string, ChatMessage[]>;
    pendingByChat: Record<string, ChatMessage[]>;
    pagingByChat: Record<string, ChatPaging>;
    historyGen: number;
    currentChat: string | null;
    currentChatType: ChatKind;
    loading: boolean;
    conversations: Conversation[];
}

const initialState: ChatState = {
    messagesByChat: {},
    pendingByChat: {},
    pagingByChat: {},
    historyGen: 0,
    currentChat: null,
    currentChatType: "people",
    loading: false,
    conversations: []
};

function mergeHistoryWithPending(history: ChatMessage[], pending: ChatMessage[]): ChatMessage[] {
    if (pending.length === 0) return history;

    const windowStart = Math.max(0, history.length - (pending.length + 3));
    const used = new Set<number>();
    const extra: ChatMessage[] = [];

    for (const message of pending) {
        let found = -1;
        for (let index = history.length - 1; index >= windowStart; index--) {
            if (used.has(index)) continue;
            if (history[index].sender === message.sender && history[index].content === message.content) {
                found = index;
                break;
            }
        }
        if (found >= 0) used.add(found);
        else extra.push(message);
    }
    return [...history, ...extra];
}

const chatSlice = createSlice({
    name: "chat",
    initialState,
    reducers: {
        beginChatHistoryLoad: (state, action: PayloadAction<string>) => {
            if (state.pendingByChat[action.payload] === undefined) {
                state.pendingByChat[action.payload] = [];
            }
        },
        setChatHistory: (state, action: PayloadAction<{ key: string; messages: ChatMessage[] }>) => {
            const { key, messages } = action.payload;
            state.messagesByChat[key] = mergeHistoryWithPending(messages, state.pendingByChat[key] ?? []);
            delete state.pendingByChat[key];
            state.historyGen += 1;
            state.pagingByChat[key] = {
                nextPage: 2,
                hasMore: messages.length >= HISTORY_PAGE_SIZE,
                loadingOlder: false,
                gen: state.historyGen
            };
        },
        setLoadingOlder: (state, action: PayloadAction<{ key: string; gen: number; value: boolean }>) => {
            const paging = state.pagingByChat[action.payload.key];
            if (paging && paging.gen === action.payload.gen) paging.loadingOlder = action.payload.value;
        },
        finishLoadOlder: (state, action: PayloadAction<{
            key: string; gen: number; fromPage: number; messages: ChatMessage[]; nextPage: number; hasMore: boolean;
        }>) => {
            const { key, gen, fromPage, messages, nextPage, hasMore } = action.payload;
            const paging = state.pagingByChat[key];
            const list = state.messagesByChat[key];
            if (!paging || !list || paging.gen !== gen || paging.nextPage !== fromPage) return;
            state.messagesByChat[key] = [...excludeKnownMessages(list, messages), ...list];
            paging.nextPage = nextPage;
            paging.hasMore = hasMore;
            paging.loadingOlder = false;
        },
        cancelChatHistoryLoad: (state, action: PayloadAction<string>) => {
            delete state.pendingByChat[action.payload];
        },
        appendChatMessage: (state, action: PayloadAction<{ key: string; message: ChatMessage }>) => {
            const { key, message } = action.payload;
            if (state.pendingByChat[key] !== undefined) {
                state.pendingByChat[key].push(message);
            } else if (state.messagesByChat[key] !== undefined) {
                state.messagesByChat[key].push(message);
            } else {
                state.messagesByChat[key] = [message];
            }
        },
        clearAllMessages: (state) => {
            state.messagesByChat = {};
            state.pendingByChat = {};
            state.pagingByChat = {};
        },
        setCurrentChat: (state, action: PayloadAction<string | null>) => {
            state.currentChat = action.payload;
        },
        setCurrentChatType: (state, action: PayloadAction<ChatKind>) => {
            state.currentChatType = action.payload;
        },
        setLoading: (state, action: PayloadAction<boolean>) => {
            state.loading = action.payload;
        },
        mergeConversations: (state, action: PayloadAction<Conversation[]>) => {
            const incoming = action.payload;
            const localOnly = state.conversations.filter(
                (local) => !incoming.some((item) => item.type === local.type && item.name === local.name)
            );
            state.conversations = [...localOnly, ...incoming];
        },

        upsertConversation: (state, action: PayloadAction<Conversation>) => {
            const {type, name} = action.payload;
            state.conversations = [
                action.payload,
                ...state.conversations.filter((item) => !(item.type === type && item.name === name))
            ];
        },

        removeConversation: (state, action: PayloadAction<{ type: ChatKind; name: string }>) => {
            const {type, name} = action.payload;
            state.conversations = state.conversations.filter(
                (item) => !(item.type === type && item.name === name)
            );
            const key = chatKey(type, name);

            delete state.messagesByChat[key];
            delete state.pendingByChat[key];
            delete state.pagingByChat[key];

            if (state.currentChatType === type && state.currentChat === name) {
                state.currentChat = null;
                state.currentChatType = "people";
            }
        }
    },
    extraReducers: (builder) => {
        builder.addCase(logout, () => initialState);
    }
});

export const {
    beginChatHistoryLoad,
    setChatHistory,
    setLoadingOlder,
    finishLoadOlder,
    cancelChatHistoryLoad,
    appendChatMessage,
    clearAllMessages,
    setCurrentChat,
    setCurrentChatType,
    setLoading,
    mergeConversations,
    upsertConversation,
    removeConversation
} = chatSlice.actions;

export default chatSlice.reducer;