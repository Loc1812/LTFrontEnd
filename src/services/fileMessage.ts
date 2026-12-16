export const FILE_MESSAGE_PREFIX = "[[FILE]]";
export const MAX_FILE_SIZE_MB = 20;
export const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;

const BLOCKED_EXTENSIONS = new Set([
    "exe", "msi", "bat", "cmd", "com", "scr", "pif", "cpl", "dll", "jar", "apk", "app", "dmg",
    "js", "mjs", "vbs", "vbe", "wsf", "ps1", "sh", "swf",
    "html", "htm", "xhtml", "svg"
]);

const PREVIEWABLE_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

export interface FileMessageInfo {
    name: string;
    size: number;
    mime: string;
    url: string;
}

export type FileProblem = "empty" | "tooLarge" | "blocked";

export function getFileExtension(name: string): string {
    const trimmed = name.trim();
    const dot = trimmed.lastIndexOf(".");
    return dot >= 0 ? trimmed.slice(dot + 1).toLowerCase() : "";
}

export function validateFile(file: File): FileProblem | null {
    if (file.size <= 0) return "empty";
    if (file.size > MAX_FILE_SIZE_BYTES) return "tooLarge";
    if (BLOCKED_EXTENSIONS.has(getFileExtension(file.name))) return "blocked";
    return null;
}

export function safeStorageName(name: string): string {
    const ext = getFileExtension(name).replace(/[^a-z0-9]/g, "").slice(0, 10);
    const stem = ext ? name.trim().slice(0, name.trim().lastIndexOf(".")) : name;
    const base = stem
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .replace(/đ/g, "d")
        .replace(/Đ/g, "D")
        .replace(/[^A-Za-z0-9._-]+/g, "_")
        .replace(/^[._-]+|[._-]+$/g, "")
        .slice(0, 80) || "file";
    return ext ? `${base}.${ext}` : base;
}

function shortenName(name: string, max = 100): string {
    if (name.length <= max) return name;
    const dot = name.lastIndexOf(".");
    const ext = dot > 0 && name.length - dot <= 12 ? name.slice(dot) : "";
    return name.slice(0, max - ext.length - 1) + "…" + ext;
}

export function encodeFileMessage(info: FileMessageInfo): string {
    return FILE_MESSAGE_PREFIX + JSON.stringify({
        v: 1,
        n: shortenName(info.name),
        s: info.size,
        m: info.mime,
        u: info.url
    });
}

export function parseFileMessage(content: string): FileMessageInfo | null {
    if (!content.startsWith(FILE_MESSAGE_PREFIX)) return null;
    try {
        const data: unknown = JSON.parse(content.slice(FILE_MESSAGE_PREFIX.length));
        if (typeof data !== "object" || data === null) return null;
        const {n, s, m, u} = data as Record<string, unknown>;
        if (typeof n !== "string" || n.length === 0 || n.length > 255) return null;
        if (typeof s !== "number" || !Number.isFinite(s) || s < 0) return null;
        if (typeof m !== "string" || m.length > 100) return null;
        if (typeof u !== "string" || u.length === 0 || u.length > 2048) return null;
        return {name: n, size: s, mime: m, url: u};
    } catch {
        return null;
    }
}

export function buildDownloadUrl(url: string, fileName: string): string {
    try {
        const parsed = new URL(url);
        parsed.searchParams.set("download", fileName);
        return parsed.toString();
    } catch {
        return url;
    }
}

export function isPreviewableImage(mime: string): boolean {
    return PREVIEWABLE_IMAGE_TYPES.has(mime.toLowerCase());
}

export function formatFileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    const units = ["KB", "MB", "GB"];
    let value = bytes / 1024;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit++;
    }
    return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}
