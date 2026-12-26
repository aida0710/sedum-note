// 操作の結果として出てきた部品（結果の知らせ、次に入れる欄、誤りの文）を、見える所まで送る。部品の ref に渡す。
// 画面の外（スマホでは、下に固定したボタンの帯の裏）に出ると、押しても何も起きないように見える。もう見えていれば動かさない。
// 描くたびに走らないよう、同じ関数を渡し続ける（React は、ref の関数が変わらなければ、部品が出たときにだけ呼ぶ）。

export function scrollIntoViewWhenShown(element: HTMLElement | null): void {
  element?.scrollIntoView({ block: "nearest" });
}
