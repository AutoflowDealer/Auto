import { defineBilingualMessages } from "../defineBilingualMessages";

/** The team chat page (SCRUM-1207). A `_one`/`_two`/`_few`/`_other` family is read through `counted`. */
const teamChatMessages = defineBilingualMessages({
  TalkTitle: ["Team chat", "رسائل الفريق"],
  TalkIntro: [
    "For the team only. Customer messages are in the social inbox.",
    "للفريق بس. رسائل العملاء برسائل السوشال.",
  ],
  TalkOpenPage: ["Open the team chat page", "افتح صفحة رسائل الفريق"],
  TalkNewChat: ["New chat", "محادثة جديدة"],
  TalkNewGroup: ["New group", "مجموعة جديدة"],
  TalkLoading: ["Loading the chats", "عم نجيب المحادثات"],
  TalkNotForYou: ["The team chat of this dealership is not open to you.", "رسائل فريق هالمعرض مش مفتوحة إلك."],
  TalkYesterday:["Yesterday", "مبارح"],

  // The list of chats
  TalkChats: ["Chats", "المحادثات"],
  TalkFind: ["Search a name or word", "ابحث باسم أو كلمة"],
  TalkShow: ["Which chats", "أي محادثات"],
  TalkAll: ["All", "الكل"],
  TalkNew: ["New", "جديد"],
  TalkGroups: ["Groups", "مجموعات"],
  TalkWithNew_one: ["1 chat has something new", "في جديد بمحادثة وحدة"],
  TalkWithNew_two: ["2 chats have something new", "في جديد بمحادثتين"],
  TalkWithNew_few: ["{n} chats have something new", "في جديد بـ {n} محادثات"],
  TalkWithNew_other: ["{n} chats have something new", "في جديد بـ {n} محادثة"],
  TalkNothingNew: ["No new messages", "ما في رسائل جديدة"],
  TalkNone: ["No chats yet", "ما في محادثات لسا"],
  TalkNoneNote: [
    "Talk to anyone on the team, or make a group for everyone.",
    "احكي مع أي حدا من الفريق، أو اعمل مجموعة لكم كلكم.",
  ],
  TalkNoMatch: ["No chat matches.", "ما في محادثة مطابقة."],
  TalkShowAll: ["Show them all", "بيّنهم كلهم"],
  TalkMore: ["Show more", "بيّن كمان"],
  TalkListFailed: ["The chats could not be loaded.", "ما قدرنا نجيب المحادثات."],
  TalkMutedMark: ["Muted", "مكتومة"],
  TalkYouSaid: ["You:", "إنت:"],
  TalkGroupNoName: ["Group", "مجموعة"],
  TalkPick: ["Choose a chat to read it here.", "اختار محادثة لتقرأها هون."],

  // One chat
  TalkAllChats: ["All chats", "كل المحادثات"],
  TalkFailed: ["The messages could not be loaded.", "ما قدرنا نجيب الرسائل."],
  TalkClosed: ["This chat is not open to you.", "هالمحادثة مش مفتوحة إلك."],
  TalkMute: ["Mute", "اكتم الصوت"],
  TalkUnmute: ["Unmute", "رجّع الصوت"],
  TalkSaidMuted: ["Muted. Messages arrive without a sound.", "انكتمت. بتوصل الرسائل بدون صوت."],
  TalkSaidUnmuted: ["The sound is back on.", "رجع الصوت."],
  TalkOlder: ["Show older messages", "بيّن الرسائل الأقدم"],
  TalkEmpty: ["No messages yet. Write the first one.", "ما في رسائل لسا. اكتب أول وحدة."],
  TalkYou: ["You", "إنت"],
  TalkAllNames: ["See all {n}", "شوف الكل ({n})"],
  /** Between the names of a list. */
  TalkComma: [", ", "، "],
  TalkSending: ["Sending", "عم تنبعت"],
  TalkSent: ["Sent", "انبعتت"],
  TalkArrived: ["Arrived", "وصلت"],
  TalkSeen: ["Seen", "انقرأت"],
  TalkSeenByAll: ["Seen by everyone", "شافوها الكل"],
  TalkSeenBy: ["Seen by {names}", "شافها {names}"],
  TalkNotSent: ["Not sent", "ما انبعتت"],
  TalkAgain: ["Send it again", "ابعتها مرة ثانية"],
  TalkDiscard: ["Delete it", "احذفها"],
  TalkTyping: ["{name} is writing…", "{name} عم يكتب…"],
  TalkManyTyping: ["Several people are writing…", "في أكثر من حدا عم يكتب…"],
  TalkWrite: ["Write a message", "اكتب رسالة"],
  TalkSend: ["Send", "ابعت"],

  // A car, a customer or a deal with a message
  TalkAttach: ["Add a car, customer or deal", "ضيف سيارة أو عميل أو صفقة"],
  TalkAttachTitle: ["Add to the message", "ضيف للرسالة"],
  TalkAttachNote: [
    "Someone without permission sees your message without it.",
    "اللي ما عنده صلاحية بيشوف رسالتك بدونه.",
  ],
  TalkAttachWhat: ["What?", "شو؟"],
  TalkKindCar: ["A car", "سيارة"],
  TalkKindCustomer: ["A customer", "عميل"],
  TalkKindDeal: ["A deal", "صفقة"],
  TalkFindCar: ["Which car?", "أي سيارة؟"],
  TalkFindCustomer: ["Which customer?", "أي عميل؟"],
  TalkFindDeal: ["Which deal?", "أي صفقة؟"],
  TalkFindDealHint: ["Type the deal number, like D-000026", "اكتب رقم الصفقة، مثل D-000026"],
  TalkFindFailed: ["The search is not working now.", "البحث مش شغّال هلأ."],
  TalkDeal: ["Deal", "صفقة"],

  // A new chat or group
  TalkWithWhom: ["Who do you want to talk to?", "مع مين بدك تحكي؟"],
  TalkFindPerson: ["Search a name", "ابحث بالاسم"],
  TalkNoPerson: ["Nobody by this name.", "ما في حدا بهالاسم."],
  TalkNobody: ["There is nobody else on the team yet.", "ما في حدا غيرك بالفريق لسا."],
  TalkPeopleFailed: ["The team's names could not be loaded.", "ما قدرنا نجيب أسماء الفريق."],
  TalkGroupName: ["Group name", "اسم المجموعة"],
  TalkGroupWho: ["Who is in it?", "مين فيها؟"],
  TalkGroupNote: ["You and two others at least.", "إنت وشخصين غيرك على الأقل."],
  TalkNeedName: ["Write a name for the group.", "اكتب اسم للمجموعة."],
  TalkNeedTwo: ["Choose two people or more.", "اختار شخصين أو أكثر."],
  TalkMakeGroup: ["Make the group", "اعمل المجموعة"],
});

export const teamChatEn = teamChatMessages.en;
export const teamChatAr = teamChatMessages.ar;
