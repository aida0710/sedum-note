import { describe, expect, it, vi } from "vitest";
import { formatDueTime } from "./formatTime";

vi.mock("../i18n/languageInUse", () => ({ languageInUse: () => "ja" }));

describe("期限の表示", () => {
  const now = new Date(2026, 11, 2, 9, 0);

  it("今年の期限は、月日と時刻だけを出す", () => {
    expect(formatDueTime("2026-12-24T18:30", now)).toBe("12月24日 18:30");
  });

  it("今年でない期限には、年を付ける", () => {
    expect(formatDueTime("2027-12-01T22:00", now)).toBe("2027年12月1日 22:00");
    expect(formatDueTime("2020-01-01T09:00", now)).toBe("2020年1月1日 09:00");
  });
});
