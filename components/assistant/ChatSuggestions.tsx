"use client";

import { ArrowUpLeft, ArrowUpRight, ListChecks, CarFront, UserRoundPlus, MessageSquareText } from "lucide-react";
import { words } from "@/lib/assistantLanguage";

type Translate = (english: string, arabic: string) => string;
type Allowed = (permission: string) => boolean;

export function greetingReply(message: string, l: Translate, examples: readonly string[]) {
  if (!/^(?:hi|hello|hey|مرحبا|اهلا|هلا|السلام عليكم)[!.؟]?$/u.test(words(message))) return;
  const intro = l("Hi! What would you like to do in AutoFlow? Try one of these.", "أهلاً! شو بدّك تعمل بأوتوفلو؟ جرّب واحد من هالطلبات.");
  return [intro, ...examples.filter(example => !/\p{Nd}/u.test(example)).slice(0, 2)].join("\n");
}

function taskQuestionExample(visible: boolean, l: Translate) {
  return visible && l("What tasks do I have today?", "شو عندي مهام اليوم؟");
}

export function chatExamples(allowed: Allowed, l: Translate) {
  const seeTasks = allowed("view:tasks");
  return [
    seeTasks && l("My tasks", "مهامي"),
    seeTasks && allowed("edit:tasks") && l("Complete task 1", "أنجز مهمة ١"),
    seeTasks &&
      allowed("edit:tasks") &&
      l("Reschedule task 1 to YYYY-MM-DD", "أجّل مهمة ١ إلى YYYY-MM-DD"),
    allowed("view:vehicles") && l("Available cars", "السيارات المتاحة"),
    allowed("create:customers") && l("Add customer Ali Saleh", "أضف عميل علي صالح"),
    taskQuestionExample(seeTasks, l),
    allowed("create:tasks") && l("Remind me to call Omar tomorrow", "ذكرني أتصل بعمر بكرة"),
    allowed("create:sales") &&
      allowed("view:sales") &&
      allowed("view:customers") &&
      allowed("view:vehicles") &&
      l("Start a financed deal for Ali", "افتح صفقة تمويل لعلي"),
    allowed("view:sales") &&
      allowed("view:customers") &&
      allowed("view:vehicles") &&
      l("Prepare a cash quote for Ali", "جهز عرض سعر كاش لعلي"),
    allowed("create:leads") &&
      allowed("view:customers") &&
      l("New lead Ali from Instagram", "فرصة جديدة لعلي من إنستغرام"),
    allowed("create:expenses") && l("Detailed expense form", "نموذج المصروف التفصيلي"),
    allowed("view:finance") && l("Collections summary", "ملخص التحصيل"),
    allowed("view:reports") && l("Lead conversion this month", "تحويل الفرص هذا الشهر"),
    allowed("view:reports") && allowed("view:cost_price") && l("Inventory value", "قيمة المخزون"),
    allowed("view:reports") && allowed("view:cost_price") && l("Sales report this month", "مبيعات الشهر"),
    allowed("view:reports") && allowed("view:cost_price") && l("Expense report this month", "مصاريف الشهر"),
    l("Notifications", "الإشعارات"),
    l("Archive notification 1", "أرشف إشعار ١"),
    l("Pages", "الصفحات"),
    l("Screen", "الشاشة"),
  ].filter((s): s is string => typeof s === "string");
}

export function ChatSuggestions({ ar, l, locked, started, allowed, suggested, submit, choose, onExpenseForm }: Readonly<{
  ar: boolean; l: Translate; locked: boolean; started: boolean; allowed: Allowed;
  suggested: string[]; submit: (message: string) => Promise<void>; choose: (text: string) => void; onExpenseForm: () => void;
}>) {
  const Arrow = ar ? ArrowUpLeft : ArrowUpRight;
  return (
    <div>
      {!started && !!suggested.length && (
        <div className="flex flex-wrap gap-1.5">
          {suggested.map((ex) => {
            const Icon =
              ex === l("My tasks", "مهامي")
                ? ListChecks
                : ex === l("Available cars", "السيارات المتاحة")
                  ? CarFront
                  : ex === l("Add customer Ali Saleh", "أضف عميل علي صالح")
                    ? UserRoundPlus
                    : MessageSquareText;
            return (
              <button
                type="button"
                key={ex}
                className="inline-flex min-h-11 items-center gap-2 rounded-full border border-(--show-pill) px-3 py-1 text-start text-sm font-semibold hover:bg-(--show-panel) focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
                disabled={locked}
                onClick={() => {
                  choose(ex);
                }}
              >
                <Icon className="size-4 shrink-0 text-(--show-accent-text)" aria-hidden />
                {ex}
                <Arrow aria-hidden className="ms-auto size-4 shrink-0 text-muted-foreground" />
              </button>
            );
          })}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-2 text-sm">
        <button
          type="button"
          className="min-h-11 text-start font-semibold text-(--show-accent-text)"
          disabled={locked}
          onClick={() => void submit(l("Help", "مساعدة"))}
        >
          {l("Commands and pages", "الأوامر والصفحات")}
        </button>
        <button
          type="button"
          className="min-h-11 text-start font-semibold"
          disabled={locked}
          onClick={() => void submit(l("Screen", "الشاشة"))}
        >
          {l("Use this page", "تحكّم بالصفحة")}
        </button>
        {started && allowed("create:expenses") && (
          <button
            type="button"
            className="min-h-11 text-start font-semibold"
            disabled={locked}
            onClick={onExpenseForm}
          >
            {l("Detailed expense form", "نموذج المصروف التفصيلي")}
          </button>
        )}
      </div>
    </div>
  );
}
