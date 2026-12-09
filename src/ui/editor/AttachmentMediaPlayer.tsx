// 添付した音声と動画を、メモの中で再生する。開いたときに復号して、再生を始める。
// 読み込んでいる間と、読めなかったときは、そう出す。この環境が再生できない形式の動画は、保存してほかのアプリで開くよう案内する。

import { useState } from "react";
import { translate } from "../i18n/translate";
import { useAttachmentUrl } from "./attachmentReader";
import { AttachmentUnavailable } from "./AttachmentUnavailable";

type AttachmentMediaPlayerProps = { kind: "audio" | "video"; attachmentId: string; mimeType: string };

export function AttachmentMediaPlayer({ kind, attachmentId, mimeType }: AttachmentMediaPlayerProps) {
  const media = useAttachmentUrl(attachmentId, mimeType);
  // 再生できる形式は OS と WebView で違う（Linux は入っているコーデックしだい）ので、再生してみて分かる。
  const [isUnplayable, setIsUnplayable] = useState(false);
  if (media.state === "unavailable") {
    return <AttachmentUnavailable reason={media.reason} onReload={media.reload} className={`attachment-${kind}`} />;
  }
  if (media.state === "loading") {
    return <div className={`attachment-${kind} hint`} role="status">{translate(kind === "audio" ? "editor.audioLoading" : "editor.videoLoading")}</div>;
  }
  if (kind === "audio") {
    return <audio className="attachment-audio" src={media.url} controls autoPlay />;
  }
  if (isUnplayable) {
    return <div className="attachment-video hint" role="status">{translate("editor.videoUnplayable")}</div>;
  }
  return <video className="attachment-video" src={media.url} controls autoPlay playsInline onError={() => setIsUnplayable(true)} />;
}
