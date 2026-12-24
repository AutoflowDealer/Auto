import { defineBilingualMessages } from "../defineBilingualMessages";

/**
 * The "Plan and billing" and "What you told us" settings pages (SCRUM-1207). A sentence about what
 * happens next says only what the server does. Asking for a plan emails the AutoFlow team, and the
 * server does not tell the page whether that email went out, so no text here says it arrived.
 */
const settingsAccountMessages = defineBilingualMessages({
  // Plan and billing
  BillFailed: ["Your plan could not be loaded.", "ما قدرنا نجيب باقتك."],
  BillLoading: ["Loading your plan", "عم نجيب باقتك"],
  BillPlan_free: ["Free", "المجانية"],
  BillPlan_starter: ["Starter", "المبتدئة"],
  BillPlan_professional: ["Professional", "الاحترافية"],
  BillPlan_enterprise: ["Enterprise", "المؤسسية"],
  BillPlanName: ["{plan} plan", "الباقة {plan}"],
  BillCars_one: ["{n} car", "سيارة وحدة"],
  BillCars_two: ["{n} cars", "سيارتين"],
  BillCars_few: ["{n} cars", "{n} سيارات"],
  BillCars_other: ["{n} cars", "{n} سيارة"],
  BillPeople_one: ["{n} person", "شخص واحد"],
  BillPeople_two: ["{n} people", "شخصين"],
  BillPeople_few: ["{n} people", "{n} أشخاص"],
  BillPeople_other: ["{n} people", "{n} شخص"],

  // The sentence. Its [bracketed] words are coloured.
  BillFine: ["You are on the [{plan} plan].", "إنت على [الباقة {plan}]."],
  BillFineNoLimit: ["You are on the [{plan} plan], with no limit on cars or people.", "إنت على [الباقة {plan}]، بدون حد للسيارات والفريق."],
  BillCarsNear: ["There is room for [{cars}] more.", "باقي مكان لـ [{cars}]."],
  BillCarsFull: ["The plan has [no room] for another car.", "[ما في مكان] لسيارة جديدة بالباقة."],
  BillCarsOver: ["You have [{cars}] more than the plan takes.", "عندك [{cars}] زيادة عن حد الباقة."],
  BillPeopleNear: ["The team has room for [{people}] more.", "باقي مكان لـ [{people}] بالفريق."],
  BillPeopleFull: ["The team is [full].", "الفريق [مليان]."],
  BillPeopleOver: ["The team has [{people}] more than the plan takes.", "الفريق فيه [{people}] زيادة عن حد الباقة."],
  BillStopped_past_due: ["[Payment is late] on your {plan} plan.", "[الدفع متأخر] على الباقة {plan}."],
  BillStopped_cancelled: ["Your {plan} plan is [cancelled].", "الباقة {plan} [ملغية]."],
  BillStopped_expired: ["Your {plan} plan has [ended].", "الباقة {plan} [خلصت]."],
  BillStoppedNote: [
    "Until AutoFlow turns it back on, you have the limits and features of the Free plan. What you already added stays.",
    "لحد ما فريق أوتوفلو يرجّعها، إلك حدود وميزات الباقة المجانية. واللي ضفته من قبل بيضل.",
  ],
  BillRunsUntil: [
    "The {plan} plan runs until {date}. If AutoFlow does not renew it, you go to the Free plan.",
    "الباقة {plan} ماشية لحد {date}. وإذا ما جدّدها فريق أوتوفلو، بترجع للباقة المجانية.",
  ],
  BillWrite: ["Write to AutoFlow", "اكتب لأوتوفلو"],
  BillAskBigger: ["Ask for a bigger plan", "اطلب باقة أكبر"],

  // What is used
  BillUsed: ["{used} of {max}", "{used} من {max}"],
  BillCarsLabel: ["Cars, sold ones included", "سيارات، مع المباعة"],
  BillPeopleLabel: ["People in the team", "أشخاص بالفريق"],
  BillNoLimit: ["No limit", "بدون حد"],
  BillCarsRefused: ["The new car form refuses another car until there is room.", "نموذج السيارة الجديدة ما بياخد سيارة زيادة لحد ما يصير في مكان."],
  BillPeopleRefused: ["Nobody new can join the team until there is room.", "ما حدا جديد بيقدر ينضم للفريق لحد ما يصير في مكان."],

  // The plans
  BillPlans: ["Plans", "الباقات"],
  BillPlansNote: ["Price per month", "السعر بالشهر"],
  BillRoom: ["{cars} and {people}", "{cars} و{people}"],
  BillNoLimits: ["No limit on cars or people", "بدون حد للسيارات والفريق"],
  BillNow: ["Your plan now", "باقتك هلأ"],
  BillWorksNow: ["What works now", "الشغّالة هلأ"],
  BillState_past_due: ["Payment is late", "الدفع متأخر"],
  BillState_cancelled: ["Cancelled", "ملغية"],
  BillState_expired: ["Ended", "خلصت"],
  BillAsk: ["Ask for it", "اطلبها"],
  BillFree: ["Free", "مجاناً"],
  BillYearly: ["or {price} a month if billed for a year", "أو {price} بالشهر إذا الدفع عن سنة"],
  BillIncludes: ["What each plan has", "شو في بكل باقة"],
  BillHowItWorks: [
    "You do not pay inside AutoFlow. A plan changes when the AutoFlow team changes it, or when a paid plan reaches its end date. To stop your plan, or for any question, write to",
    "ما في دفع من داخل النظام. الباقة بتتغيّر لما يغيّرها فريق أوتوفلو، أو لما تخلص مدة الباقة المدفوعة. لتوقف باقتك أو لأي سؤال، اكتب على",
  ],

  // Asking for a plan
  BillAskTitle: ["Ask for the {plan} plan", "اطلب الباقة {plan}"],
  BillAskNote: [
    "This is only a request to the AutoFlow team, with your name, your email and what you write here. Nothing is charged, and your plan stays as it is until they change it.",
    "هاد طلب بس لفريق أوتوفلو، ومعه اسمك وإيميلك واللي بتكتبه هون. ما بينسحب منك شي، وباقتك بتضل زي ما هي لحد ما يغيّروها.",
  ],
  BillWhichPlan: ["Which plan?", "أي باقة؟"],
  BillNeedPlan: ["Choose a plan.", "اختار باقة."],
  BillRoomFor: ["Room for {room}. You have {cars} and {people} now.", "بتوسع {room}. وعندك هلأ {cars} و{people}."],
  BillRoomForAll: ["No limit on cars or people.", "بدون حد للسيارات والفريق."],
  BillPhone: ["A number to call you on", "رقم نحكي معك عليه"],
  BillNeedPhone: ["Write a phone number.", "اكتب رقم تلفون."],
  BillNote: ["Note", "ملاحظة"],
  BillSend: ["Send the request", "ابعت الطلب"],
  BillAsked: [
    "Your request for the {plan} plan was passed on. This page cannot see whether the email arrived, so if nobody contacts you, write to",
    "مرّرنا طلبك للباقة {plan}. هالصفحة ما بتعرف إذا وصل الإيميل، فإذا ما حدا حكى معك اكتب على",
  ],
  BillPassedOn: ["Your request was passed on. There is a note about it at the top of the page.", "مرّرنا طلبك. في ملاحظة عنه بأول الصفحة."],
  BillAskTooMany: ["You asked several times in a row. Wait a few minutes, then try again.", "طلبت كذا مرة ورا بعض. استنى كم دقيقة وجرّب كمان مرة."],
  BillAskUnknown: [
    "We could not confirm that the request went through. What you wrote is still here. Try again, or write to subscriptions@autoflowdealer.com.",
    "ما قدرنا نتأكد إنه الطلب مشي. اللي كتبته لسا هون. جرّب كمان مرة، أو اكتب على subscriptions@autoflowdealer.com.",
  ],

  // What you told us
  TellNote: [
    "What you sent the AutoFlow team, and their answers. Your colleagues' notes are not here.",
    "المشاكل والأفكار اللي بعتها إنت لفريق أوتوفلو، وردودهم. اللي بعتوه زملاءك مش هون.",
  ],
  TellNotesFailed: ["Your notes could not be loaded.", "ما قدرنا نجيب ملاحظاتك."],
  TellSend: ["Send a note", "ابعت ملاحظة"],
  TellEmptyTitle: ["You have not sent anything yet", "ما بعتت شي لسا"],
  TellEmptyNote: [
    "If something is wrong or you have an idea, tell us. An answer from the team shows here.",
    "إذا في شي مش زابط أو عندك فكرة، احكيلنا. ورد الفريق بيبيّن هون.",
  ],
  TellKind: ["Kind", "النوع"],
  TellState: ["State", "الحالة"],
  TellAll: ["All", "الكل"],
  TellProblems: ["Problems", "مشاكل"],
  TellIdeas: ["Ideas", "أفكار"],
  TellAnyState: ["Open and closed", "المفتوحة والمسكّرة"],
  TellOpenOnly: ["Still open", "لسا مفتوحة"],
  TellClosedOnly: ["Closed", "مسكّرة"],
  TellNoMatch: ["None of your notes match these choices.", "ما في ملاحظة من ملاحظاتك بهالاختيارات."],
  TellShowAll: ["Show all my notes", "بيّن كل ملاحظاتي"],
  TellProblem: ["Problem", "مشكلة"],
  TellIdea: ["Idea", "فكرة"],
  TellRowNote: ["{kind}, {date}", "{kind}، {date}"],
  TellAnswered: ["Answered", "في رد"],
  TellOpen: ["Still open", "لسا مفتوحة"],
  TellClosed: ["Closed", "مسكّرة"],
  TellAnsweredClosed: ["Answered and closed", "في رد ومسكّرة"],
  TellYou: ["You", "إنت"],
  TellTeam: ["AutoFlow team", "فريق أوتوفلو"],
  TellFrom: ["Sent from the page:", "انبعتت من صفحة:"],
  TellNoAnswer: ["No answer yet.", "ما في رد لسا."],
  TellClosedNoAnswer: ["It was closed without a written answer.", "تسكّرت بدون رد مكتوب."],
});

export const settingsAccountEn = settingsAccountMessages.en;
export const settingsAccountAr = settingsAccountMessages.ar;
