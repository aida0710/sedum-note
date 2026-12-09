// 本文の添付（写真・ファイル）の右クリックで開くメニュー（指で押す端末では長押し）。押した所に開く。

import type { LucideIcon } from "lucide-react";
import { type MouseEvent as ReactMouseEvent, useState } from "react";
import { createPortal } from "react-dom";
import { ICON_SIZE } from "../shared/iconSizes";
import { PopupMenu } from "../shared/PopupMenu";

// メニューを開いた、画面の上の位置。
export type AttachmentMenuPoint = { clientX: number; clientY: number };

export type AttachmentMenuItem = { label: string; Icon: LucideIcon; onSelect: () => void; danger?: boolean };

// 右クリックした所を覚え、ブラウザのメニューの代わりに AttachmentMenu を開く。
export function useAttachmentMenuPoint(): { point: AttachmentMenuPoint | null; openAt: (event: ReactMouseEvent) => void; close: () => void } {
  const [point, setPoint] = useState<AttachmentMenuPoint | null>(null);
  return {
    point,
    openAt: (event) => {
      event.preventDefault();
      setPoint({ clientX: event.clientX, clientY: event.clientY });
    },
    close: () => setPoint(null),
  };
}

type AttachmentMenuProps = {
  point: AttachmentMenuPoint;
  // 区切りの線で分ける、項目のまとまり。空のまとまりは出さない。
  itemGroups: AttachmentMenuItem[][];
  onClose: () => void;
};

export function AttachmentMenu({ point, itemGroups, onClose }: AttachmentMenuProps) {
  // PopupMenu は要素の下に開くので、押した所に大きさの無い要素を置いて、そこから開く。
  const [anchor, setAnchor] = useState<HTMLSpanElement | null>(null);
  // 本文の中に置くと、メニューの中のキーの操作が本文にも届くので、画面の直下に出す。
  return createPortal(
    <>
      <span ref={setAnchor} className="attachment-menu-point" style={{ left: point.clientX, top: point.clientY }} />
      {anchor && (
        <PopupMenu anchor={anchor} onClose={onClose} align="start">
          {itemGroups.filter((items) => items.length > 0).map((items) => (
            <div key={items.map((item) => item.label).join("/")} className="menu-group" role="group">
              {items.map(({ label, Icon, onSelect, danger }) => (
                <button key={label} type="button" className={`menu-item${danger ? " danger" : ""}`} role="menuitem"
                  onClick={() => {
                    onClose();
                    onSelect();
                  }}>
                  <Icon size={ICON_SIZE.row} />{label}
                </button>
              ))}
            </div>
          ))}
        </PopupMenu>
      )}
    </>,
    document.body,
  );
}
