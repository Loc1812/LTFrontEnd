import {useState} from "react";
import {useTranslation} from "react-i18next";
import {
    buildDownloadUrl,
    formatFileSize,
    getFileExtension,
    isPreviewableImage,
    type FileMessageInfo
} from "../../services/fileMessage";
import {isTrustedFileUrl} from "../../services/supabase";

interface FileMessageProps {
    info: FileMessageInfo;
    onMediaLoad?: () => void;
}

function iconFor(info: FileMessageInfo): string {
    const ext = getFileExtension(info.name);
    const mime = info.mime.toLowerCase();
    if (mime.startsWith("image/")) return "fa-file-image";
    if (mime.startsWith("video/")) return "fa-file-video";
    if (mime.startsWith("audio/")) return "fa-file-audio";
    if (ext === "pdf") return "fa-file-pdf";
    if (["zip", "rar", "7z", "tar", "gz"].includes(ext)) return "fa-file-zipper";
    if (["doc", "docx"].includes(ext)) return "fa-file-word";
    if (["xls", "xlsx", "csv"].includes(ext)) return "fa-file-excel";
    if (["ppt", "pptx"].includes(ext)) return "fa-file-powerpoint";
    if (["txt", "md", "rtf"].includes(ext)) return "fa-file-lines";
    return "fa-file";
}

function FileMessage({info, onMediaLoad}: FileMessageProps) {
    const {t} = useTranslation();
    const [imageFailed, setImageFailed] = useState(false);
    const trusted = isTrustedFileUrl(info.url);
    const downloadUrl = buildDownloadUrl(info.url, info.name);

    const meta = (
        <span className="file-card-meta">
            <span className="file-card-name" title={info.name}>{info.name}</span>
            <span className="file-card-sub">{formatFileSize(info.size)}</span>
        </span>
    );

    if (!trusted) {
        return (
            <div className="file-card file-card-invalid">
                <i className={`fa-solid ${iconFor(info)} file-card-icon`} aria-hidden="true"></i>
                <span className="file-card-meta">
                    <span className="file-card-name" title={info.name}>{info.name}</span>
                    <span className="file-card-sub">{t("fileLinkInvalid")}</span>
                </span>
            </div>
        );
    }

    if (isPreviewableImage(info.mime) && !imageFailed) {
        return (
            <div className="file-image-box">
                <a href={downloadUrl} rel="noopener noreferrer" className="file-image-link"
                   title={t("downloadFile")}>
                    <img className="file-image" src={info.url} alt={info.name}
                         onLoad={onMediaLoad} onError={() => setImageFailed(true)}/>
                </a>
                <span className="file-card-sub">{info.name} · {formatFileSize(info.size)}</span>
            </div>
        );
    }

    return (
        <a className="file-card" href={downloadUrl} rel="noopener noreferrer"
           download={info.name} title={t("downloadFile")}>
            <i className={`fa-solid ${iconFor(info)} file-card-icon`} aria-hidden="true"></i>
            {meta}
            <i className="fa-solid fa-download file-card-action" aria-hidden="true"></i>
        </a>
    );
}

export default FileMessage;
