// 本文の Web のリンクの中にカーソルがある間、そのすぐ下に出す小さな面。リンク先の URL を見せ、開く・編集・解除のボタンを置く。
// 本文と一緒に送られるよう、本文のすぐ後ろに置いた高さ 0 の要素を基準に描く（NoteEditor が EditorContent の次に置く）。
// エディタを包む要素は tiptap のもので、エディタを片付けるときに中身を別の要素へ移す。そこへ描くと、
// React が面を取り除けずに画面全体が落ちる。

import { type Editor, useEditorState } from "@tiptap/react";
import { ExternalLink, type LucideIcon, Pencil, Unlink } from "lucide-react";
import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { type MessageKey, translate } from "../i18n/translate";

import { openableWebLinkUrl } from "../shared/openableWebLinkUrl";
import { ICON_SIZE } from "../shared/iconSizes";

// カーソルの行と面の間（px）。
const GAP_BELOW_LINE = 6;
// 面の左端を、カーソルよりどれだけ左に置くか（px）。カーソルの真下に URL の頭が来るように。
const LEFT_OF_CURSOR = 12;

type WebLinkPopoverProps = {
  editor: Editor;
  onOpenLink: (url: string) => void;
  // 新しいリンク先を聞く。やめたら null。
  onAskLink: (currentUrl: string) => Promise<string | null>;
};

// カーソル（選択なし）のあるリンクの、リンク先と、カーソルの位置。本文にフォーカスが無いときと、リンクの外では null。
function webLinkAtCursor(editor: Editor): { href: string; cursor: number } | null {
  const { selection, schema } = editor.state;
  const linkType = schema.marks.link;
  // エディタが画面に付く前と外れたあとは、view に触ると例外になる（tiptap は付く前の view を代わりの物で返し、
  // 知らない属性を読むと投げる）。ロックを解除した直後の最初の描画がこれに当たると、画面全体が落ちる。
  if (!selection.empty || !linkType || !editor.isInitialized || !editor.view.hasFocus()) {
    return null;
  }
  // リンクのすぐ前とすぐ後ろ（リンクの端）にカーソルがあるときも、そのリンクとして扱う。
  const { nodeBefore, nodeAfter } = selection.$from;
  const linkMark = [...(nodeAfter?.marks ?? []), ...(nodeBefore?.marks ?? [])].find((mark) => mark.type === linkType);
  const href: unknown = linkMark?.attrs.href;
  return typeof href === "string" && href !== "" ? { href, cursor: selection.from } : null;
}

export function WebLinkPopover({ editor, onOpenLink, onAskLink }: WebLinkPopoverProps) {
  const link = useEditorState({ editor, selector: ({ editor: current }) => webLinkAtCursor(current) });
  const anchorRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const popover = popoverRef.current;
    if (!link || !anchor || !popover) {
      setPosition(null);
      return;
    }
    const cursorBox = editor.view.coordsAtPos(link.cursor);
    const anchorBox = anchor.getBoundingClientRect();
    const rightmostLeft = Math.max(0, anchorBox.width - popover.offsetWidth);
    setPosition({
      top: cursorBox.bottom - anchorBox.top + GAP_BELOW_LINE,
      left: Math.min(Math.max(0, cursorBox.left - anchorBox.left - LEFT_OF_CURSOR), rightmostLeft),
    });
  }, [link, editor]);
  return (
    <div ref={anchorRef} className="web-link-popover-anchor">
      {link && <WebLinkActions editor={editor} link={link} popoverRef={popoverRef} position={position} onOpenLink={onOpenLink} onAskLink={onAskLink} />}
    </div>
  );
}

type WebLinkActionsProps = WebLinkPopoverProps & {
  link: { href: string };
  popoverRef: RefObject<HTMLDivElement | null>;
  // 置く場所を測り終えるまでは null（見えないまま描いて、大きさを測る）。
  position: { top: number; left: number } | null;
};

function WebLinkActions({ editor, link, popoverRef, position, onOpenLink, onAskLink }: WebLinkActionsProps) {
  const openableUrl = openableWebLinkUrl(link.href);
  const editLink = async () => {
    const href = await onAskLink(link.href);
    if (href) {
      editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    }
  };
  const action = (label: MessageKey, Icon: LucideIcon, onPress: () => void) => (
    // 押しても、本文からフォーカスとカーソルを奪わない。
    <button type="button" className="tool" title={translate(label)} aria-label={translate(label)} onMouseDown={(event) => event.preventDefault()} onClick={onPress}>
      <Icon size={ICON_SIZE.button} />
    </button>
  );
  return (
    <div ref={popoverRef} className="web-link-popover" role="group" aria-label={translate("editor.link")} contentEditable={false}
      style={position ?? { visibility: "hidden" }}>
      <span className="web-link-url" title={link.href}>{link.href}</span>
      {openableUrl && action("editor.openLink", ExternalLink, () => onOpenLink(openableUrl))}
      {editor.isEditable && action("editor.editLink", Pencil, () => void editLink())}
      {editor.isEditable && action("editor.removeLink", Unlink, () => editor.chain().focus().extendMarkRange("link").unsetLink().run())}
    </div>
  );
}
