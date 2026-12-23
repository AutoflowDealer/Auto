/**
 * DRAFT wording, not approved (SCRUM-1180). The only words the lead agent may
 * send, copied from `docs/lead-agent/reply-sentences.md`; a test keeps the two
 * equal. No sentence may state an amount of money.
 */
import type { ReplyKey } from "../../../utils/leadAgentVocabulary";
import type { DraftLocale } from "../draftAnswers";

export const REPLY_SENTENCES = {
  firstContact: {
    ar: 'أهلاً وسهلاً فيك! معك المساعد الآلي لـ{dealershipName}. اسألني عن أي سيارة، وإذا حابب تحكي مع حدا من الموظفين اكتبلي "بدي موظف".',
    en: 'Hi, welcome! This is the automated assistant for {dealershipName}. Ask me about any car, and if you\'d like to talk to someone from our team, just write "I want a person".',
  },
  greeting: {
    ar: "أهلين فيك، كيف بقدر أساعدك؟",
    en: "Hi again, how can I help?",
  },
  whichCar: {
    ar: "على أي سيارة بتسأل؟ ابعتلي صورتها أو نوعها وموديلها وبفيدك.",
    en: "Which car are you asking about? Send me a photo of it, or its make and model, and I'll help.",
  },
  available: {
    ar: "{make} {model} {year} لسّا موجودة عنا وجاهزة للمعاينة.",
    en: "The {year} {make} {model} is still with us and ready to view.",
  },
  notAvailable: {
    ar: "للأسف {make} {model} {year} مش متوفرة هلأ.",
    en: "Sorry, the {year} {make} {model} isn't available right now.",
  },
  specs: {
    ar: "مواصفاتها: الممشى {mileage} كم، اللون {colour}، الجير {transmission}{inspectionClause}.",
    en: "Its details: {mileage} km, {colour}, {transmission} transmission{inspectionClause}.",
  },
  inspectionClause: {
    ar: "، ومفحوصة",
    en: ", and it has passed inspection",
  },
  location: {
    ar: "معرضنا في {address}، ودوامنا {hours}. أهلاً فيك بأي وقت.",
    en: "Our showroom is at {address}, open {hours}. You're welcome any time.",
  },
  inviteVisit: {
    ar: "شو رأيك تيجي تشوفها وتجربها؟ احكيلي أي يوم وأي ساعة بناسبوك.",
    en: "Would you like to come and see it and take a test drive? Tell me which day and time suit you.",
  },
  askPhone: {
    ar: "تمام! ممكن رقم تلفونك عشان زميلنا يأكدلك الموعد؟ وإذا ما بتحب، عادي، منأكدلك هون.",
    en: "Great! Could I have your phone number so a colleague can confirm the appointment? If you'd rather not, that's fine, we'll confirm here.",
  },
  visitRequested: {
    ar: "سجّلت طلبك يوم {day} الساعة {time}. زميلنا رح يأكدلك الموعد بأقرب وقت.",
    en: "I've noted your request for {day} at {time}. A colleague will confirm it shortly.",
  },
  visitRequestedAfterHours: {
    ar: "سجّلت طلبك يوم {day} الساعة {time}. زميلنا رح يتواصل معك الصبح ويأكدلك الموعد.",
    en: "I've noted your request for {day} at {time}. A colleague will contact you in the morning to confirm it.",
  },
  visitConfirmed: {
    ar: "تم تأكيد موعدك يوم {day} الساعة {time} في {dealershipName}. بنستناك!",
    en: "Your appointment on {day} at {time} at {dealershipName} is confirmed. See you then!",
  },
  handover: {
    ar: "هاد السؤال بجاوبك عليه زميلنا مباشرة، ورح يتواصل معك بأقرب وقت.",
    en: "A colleague will answer this one directly and will be in touch shortly.",
  },
  handoverAfterHours: {
    ar: "هاد السؤال بجاوبك عليه زميلنا مباشرة، ورح يتواصل معك الصبح أول ما نفتح.",
    en: "A colleague will answer this one directly and will contact you in the morning when we open.",
  },
  handoverRequested: {
    ar: "أكيد، حوّلتك لزميلنا ورح يرد عليك بأقرب وقت.",
    en: "Of course, I've passed you to a colleague who will reply shortly.",
  },
  commentReply: {
    ar: "بعتنالك رسالة عالخاص.",
    en: "We've sent you a private message.",
  },
} as const satisfies Record<ReplyKey, Record<DraftLocale, string>>;

export type { ReplyKey };

/** Cut from `location` when a value is missing; each must match the location sentence above exactly. */
export const LOCATION_CLAUSES: Record<DraftLocale, { address: string; hours: string }> = {
  ar: { address: "معرضنا في {address}، و", hours: "، ودوامنا {hours}" },
  en: { address: "at {address}, ", hours: ", open {hours}" },
};

export const LIST_SEPARATOR: Record<DraftLocale, string> = { ar: "، ", en: ", " };
