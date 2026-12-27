import { defineBilingualMessages } from "../defineBilingualMessages";

/**
 * The "AutoFlow dealer network" settings page (SCRUM-1207). The free days run from the first time
 * the dealer joined, whether listed or not. When they are over, buyers' car requests stop arriving
 * and replies are refused; trade-in requests still arrive (docs/adr/2026-12-24-scrum1207-...).
 */
const settingsNetworkMessages = defineBilingualMessages({
  NetworkFailed: ["The network settings could not be loaded.", "ما قدرنا نجيب إعدادات الشبكة."],
  NetworkLoading: ["Loading the network settings", "عم نجيب إعدادات الشبكة"],
  NetworkNote: ["How buyers find you", "هيك بيلاقيك المشتري"],
  NetworkOpenRequests: ["Open requests", "افتح الطلبات"],
  NetworkPlans: ["See the plans", "شوف الباقات"],

  // Not joined
  NetworkOffTitle: ["People are looking for cars, and you are not listed", "ناس بتدوّر على سيارة، وإنت مش مبيّن"],
  NetworkOffNote: [
    "A buyer writes what they want, and it reaches the dealers who may have it.",
    "المشتري بيكتب شو بدو، والطلب بيوصل للمعارض اللي ممكن تكون عندها.",
  ],
  NetworkFirstDays: ["The first 60 days are free, from the day you join.", "أول 60 يوم مجاناً، من يوم ما تشترك."],
  NetworkDaysRun_one: ["1 of your 60 free days is left. They have been running since you first joined.", "باقي يوم واحد من الستين المجانية. هي عم تمشي من أول ما اشتركت."],
  NetworkDaysRun_two: ["{n} of your 60 free days are left. They have been running since you first joined.", "باقي يومين من الستين المجانية. هي عم تمشي من أول ما اشتركت."],
  NetworkDaysRun_few: ["{n} of your 60 free days are left. They have been running since you first joined.", "باقي {n} أيام من الستين المجانية. هي عم تمشي من أول ما اشتركت."],
  NetworkDaysRun_other: ["{n} of your 60 free days are left. They have been running since you first joined.", "باقي {n} يوم من الستين المجانية. هي عم تمشي من أول ما اشتركت."],
  NetworkDaysGone: [
    "Your 60 free days are over. You would be listed, but new car requests would not reach you.",
    "الستين يوم المجانية خلصت. معرضك بيبيّن، بس طلبات السيارات الجديدة ما بتوصلك.",
  ],
  NetworkJoin: ["Join the network", "اشترك بالشبكة"],
  NetworkJoinFree: ["Join, 60 days free", "اشترك، 60 يوم مجاناً"],
  NetworkJoinAgain: ["Join again", "ارجع اشترك"],
  NetworkJoinNote: [
    "Anyone can see your name, phone, address, logo, areas and makes.",
    "أي حدا بيقدر يشوف اسم معرضك وتلفونه وعنوانه وشعاره ومناطقك وماركاتك.",
  ],
  NetworkJoined: ["Buyers can now see you.", "صار معرضك مبيّن للمشترين."],

  // Joined
  NetworkFree_one: ["Buyers can see you. 1 of your 60 free days is left.", "معرضك مبيّن للمشترين. باقي يوم واحد من الستين المجانية."],
  NetworkFree_two: ["Buyers can see you. {n} of your 60 free days are left.", "معرضك مبيّن للمشترين. باقي يومين من الستين المجانية."],
  NetworkFree_few: ["Buyers can see you. {n} of your 60 free days are left.", "معرضك مبيّن للمشترين. باقي {n} أيام من الستين المجانية."],
  NetworkFree_other: ["Buyers can see you. {n} of your 60 free days are left.", "معرضك مبيّن للمشترين. باقي {n} يوم من الستين المجانية."],
  NetworkOverTitle: ["Your 60 free days are [over].", "الستين يوم المجانية [خلصت]."],
  NetworkOverNote: [
    "You are still listed. New car requests do not reach you, and you cannot reply to the ones you have, until AutoFlow gives you a requests package. Trade-in requests still arrive.",
    "معرضك لسا مبيّن. بس طلبات السيارات الجديدة ما بتوصلك، وما بتقدر ترد على اللي عندك، لحد ما يفتحلك أوتوفلو باقة طلبات. طلبات تبديل السيارات لسا بتوصل.",
  ],
  NetworkPackage: ["Buyers can see you. You sent {used} of the {quota} replies in your package.", "معرضك مبيّن للمشترين. بعتت {used} من {quota} رد بباقتك."],
  NetworkPackageUntil: ["The count starts again on {date}.", "العد بيرجع من أول يوم {date}."],
  NetworkFullTitle: ["You used [all {quota} replies] in your package.", "خلّصت [كل الـ {quota} رد] اللي بباقتك."],
  NetworkFullNote: [
    "New car requests do not reach you, and you cannot reply, until {date}. You are still listed, and trade-in requests still arrive.",
    "طلبات السيارات الجديدة ما بتوصلك، وما بتقدر ترد، لحد {date}. معرضك لسا مبيّن، وطلبات تبديل السيارات لسا بتوصل.",
  ],
  NetworkNoQuotaTitle: ["Your package has [no replies] in it.", "باقتك [ما فيها ردود]."],
  NetworkNoQuotaNote: [
    "New car requests do not reach you, and you cannot reply. Write to the AutoFlow team to fix the package.",
    "طلبات السيارات الجديدة ما بتوصلك، وما بتقدر ترد. اكتب لفريق أوتوفلو ليصلّح الباقة.",
  ],
  NetworkFeatured: ["You are a featured dealer: listed before the others, with no limit on replies.", "معرضك مميز: بيبيّن قبل غيره، وبدون حد للردود."],
  NetworkPreview: ["What the buyer sees", "هيك بيشوفك المشتري"],

  // The form
  NetworkAreas: ["Which areas do you serve?", "بأي مناطق بتبيع؟"],
  NetworkAreasNote: ["One on each line, up to 20. Leave it empty for every area.", "كل منطقة بسطر، لحد 20. اتركها فاضية لكل المناطق."],
  NetworkAreasMany: ["That is {n} areas. The most is 20.", "هدول {n} منطقة. الحد 20."],
  NetworkMakes: ["Which makes do you mostly have?", "شو أكثر سيارات عندك؟"],
  NetworkMakesNote: ["One on each line, up to 40. Leave it empty for every make.", "كل شركة بسطر، لحد 40. اتركها فاضية لكل الشركات."],
  NetworkMakesMany: ["That is {n} makes. The most is 40.", "هدول {n} شركة. الحد 40."],
  NetworkWhatsapp: ["WhatsApp number for buyers", "رقم واتساب للمشترين"],
  NetworkWhatsappNote: ["Shown with your cars in the network's car search. Without it, the dealership's phone is used.", "بيبيّن مع سياراتك ببحث الشبكة. بدونه بنستعمل تلفون المعرض."],
  NetworkUnchanged: ["Nothing changed yet.", "ما في تغييرات لسا."],
  NetworkUnsaved: ["Your changes are not saved yet.", "تغييراتك لسا ما انحفظت."],
  NetworkSave: ["Save", "احفظ"],
  NetworkSaved: ["Saved.", "انحفظ."],

  // Leaving
  NetworkLeave: ["Leave the network", "اطلع من الشبكة"],
  NetworkLeaveShort: ["You disappear from the search", "معرضك بيختفي من البحث"],
  NetworkLeaveNote: [
    "Buyers no longer find you and no new requests arrive. Requests you already have stay with you. Your areas, makes and number are kept.",
    "المشترين ما بيعودوا يلاقوك وما بتوصلك طلبات جديدة. الطلبات اللي وصلتك بتضل عندك. ومناطقك وماركاتك ورقمك بيضلوا محفوظين.",
  ],
  NetworkLeaveDays: ["The free days keep running.", "الأيام المجانية بتضل عم تمشي."],
  NetworkLeaveTitle: ["Leave the network?", "تطلع من الشبكة؟"],
  NetworkLeaveOk: ["Leave", "اطلع"],
  NetworkStillSaving: [
    "Your changes are still being saved. Wait a moment, then press Leave again.",
    "تغييراتك لسا عم تنحفظ. استنى شوي، وبعدها اكبس «اطلع» كمان مرة.",
  ],
  NetworkStillLeaving: ["You are leaving the network, so this was not saved.", "إنت عم تطلع من الشبكة، فهاد ما انحفظ."],
  NetworkLeft: ["You are no longer listed.", "معرضك ما عاد مبيّن بالشبكة."],
});

export const settingsNetworkEn = settingsNetworkMessages.en;
export const settingsNetworkAr = settingsNetworkMessages.ar;
