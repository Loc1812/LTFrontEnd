import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import i18n from "../i18n";
import { safeStorageName, type FileMessageInfo } from "./fileMessage";

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim().replace(/\/+$/, "");
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();
export const SUPABASE_BUCKET = (import.meta.env.VITE_SUPABASE_BUCKET as string | undefined)?.trim() || "chat-files";

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

let client: SupabaseClient | null = null;

function getClient(): SupabaseClient {
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
        throw new Error(i18n.t("errSupabaseNotConfigured"));
    }
    if (!client) {
        client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
            auth: {persistSession: false, autoRefreshToken: false, detectSessionInUrl: false}
        });
    }
    return client;
}

function randomId(): string {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function uploadChatFile(file: File, scope: "people" | "room"): Promise<FileMessageInfo> {
    const supabase = getClient();
    const path = `${scope}/${randomId()}/${safeStorageName(file.name)}`;
    const mime = file.type || "application/octet-stream";

    const {error} = await supabase.storage.from(SUPABASE_BUCKET).upload(path, file, {
        contentType: mime,
        cacheControl: "31536000",
        upsert: false
    });
    if (error) {
        console.error("Supabase upload lỗi:", error);
        throw new Error(i18n.t("errUploadFile"));
    }

    const {data} = supabase.storage.from(SUPABASE_BUCKET).getPublicUrl(path);
    return {name: file.name, size: file.size, mime, url: data.publicUrl};
}

export function isTrustedFileUrl(rawUrl: string): boolean {
    if (!SUPABASE_URL) return false;
    try {
        const url = new URL(rawUrl);
        const base = new URL(SUPABASE_URL);
        return url.origin === base.origin
            && url.pathname.startsWith(`/storage/v1/object/public/${SUPABASE_BUCKET}/`);
    } catch {
        return false;
    }
}
