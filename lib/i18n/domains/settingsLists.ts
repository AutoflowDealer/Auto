import { defineBilingualMessages } from "../defineBilingualMessages";

/**
 * The settings pages that are a list of names (SCRUM-1207): first what they share, then each page.
 * A sentence about what a change does has to be true in the code that uses the value.
 */
const settingsListsMessages = defineBilingualMessages({
  SetListLoading: ["Loading the list", "عم نجيب القائمة"],
  SetListNotSaved: ["It was not saved. {reason}", "ما انحفظ شي. {reason}"],
  SetListShown: ["Shown", "مبيّنة"],
  SetListHidden: ["Hidden", "مخبّاية"],
  SetListRename: ["Rename", "غيّر الاسم"],
  SetListRenameOk: ["Save the name", "احفظ الاسم"],
  SetListNewName: ["New name", "الاسم الجديد"],
  SetListNeedName: ["Write the name.", "اكتب الاسم."],
  SetListTakenName: ["This name is already on the list.", "هالاسم موجود بالقائمة."],
  SetListRenamed: ["It is now called {name}.", "صار الاسم {name}."],
  SetListMove: ["Move", "غيّر المكان"],
  SetListMoveOk: ["Move it", "انقل"],
  SetListMoveWhere: ["Where should it go?", "وين يصير؟"],
  SetListMoveChoose: ["Choose a place", "اختار المكان"],
  SetListMoveNeed: ["Choose where it goes.", "اختار وين يصير."],
  SetListMoveFirst: ["First", "أول القائمة"],
  SetListMoveAfter: ["After {name}", "بعد {name}"],
  SetListMoved: ["{name} is now number {place} of {all}.", "مكان {name} صار {place} من {all}."],
  SetListDelete: ["Delete", "احذف"],
  // A list may hold "he" or "she" things in Arabic, so these speak of "the name" or of what we did.
  SetListDeleteTitle: ["Delete it for good?", "تحذف هالاسم نهائياً؟"],
  SetListDeleted: ["{name} was deleted.", "حذفنا {name}."],
  SetListHide: ["Hide", "خبّي"],
  SetListHideTitle: ["Hide it from the list?", "تخبّي هالاسم من القائمة؟"],
  SetListHid: ["{name} is hidden now.", "خبّينا {name}."],
  SetListShow: ["Show again", "رجّع للقائمة"],
  SetListShowed: ["{name} is shown again.", "رجّعنا {name} للقائمة."],
  SetListAdded: ["{name} was added.", "ضفنا {name}."],
  SetListReadyAdded: ["The ready list was added.", "حطينا القائمة الجاهزة."],

  // Lead stages
  SetStagesTitle: ["Lead stages", "مراحل المهتمين"],
  SetStagesNote: ["The steps a customer goes through, from the first contact to buying.", "الخطوات اللي بمرق فيها الزبون، من أول حكي لحد ما يشتري."],
  SetStagesFailed: ["The lead stages could not be loaded.", "ما قدرنا نجيب مراحل المهتمين."],
  SetStagesOpen: ["Still with us", "لسا معنا"],
  SetStagesFinished: ["Finished", "خلصوا"],
  SetStagesFixed: ["Always there", "مرحلة ثابتة"],
  SetStagesNoAdding: [
    "Stages cannot be added or deleted, because the work with leads depends on them.",
    "المراحل ما بتنضاف ولا بتنحذف، لأنه شغل المهتمين ماشي عليها.",
  ],
  SetStagesEmptyTitle: ["No stages here yet", "ما في مراحل هون لسا"],
  SetStagesEmptyNote: [
    "The leads page already works with the ready stages. Put them here to rename them or to hide some.",
    "صفحة المهتمين شغّالة على المراحل الجاهزة. حطها هون لتغيّر أسماءها أو تخبّي منها.",
  ],
  SetStagesUseReady: ["Use the ready stages", "حط المراحل الجاهزة"],
  SetStageFixed_NEW: ["A new lead usually starts here, so this stage always stays.", "المهتم الجديد عادةً ببلّش من هون، عشان هيك هالمرحلة بتضل."],
  SetStageFixed_WON: ["A lead comes here with its sale, so this stage always stays.", "المهتم بيجي هون مع بيعته، عشان هيك هالمرحلة بتضل."],
  SetStageFixed_LOST: ["A lead that is closed without a sale comes here, so this stage always stays.", "المهتم اللي بنسكّره بدون بيع بيجي هون، عشان هيك هالمرحلة بتضل."],
  SetStageFixedHidden: ["It is marked hidden, but leads still come here.", "معلّمة مخبّاية، بس المهتمين لسا بيجوا عليها."],
  // The phone app offers its own fixed stages and takes a source in free words, so these name the web.
  SetStageHiddenNow: ["It is not offered on the web. Leads already in it stay in it.", "ما بتنعرض للاختيار عالويب. واللي فيها من قبل ضايلين فيها."],
  SetStageStill_CONTACTED: ["A closed lead that is opened again still comes back here.", "المهتم المسكّر اللي بنرجّع نفتحه لسا برجع لهون."],
  SetStageStill_TEST_DRIVE: ["A test drive request from your website still starts here.", "طلب تجربة القيادة من موقعك لسا ببلّش من هون."],
  SetStageStill_NEGOTIATION: ["Sending a price quote can still move a lead here.", "لما تبعت عرض سعر، ممكن المهتم لسا ينتقل لهون."],
  SetStageRenameTitle: ["Rename this stage", "غيّر اسم المرحلة"],
  SetStageRenameNote: [
    "The leads page shows your own name as you write it, in Arabic and in English. A ready name is shown in the language each person uses.",
    "صفحة المهتمين بتعرض الاسم اللي من عندك زي ما بتكتبه، بالعربي وبالإنجليزي. والاسم الجاهز ببيّن لكل واحد بلغته.",
  ],
  SetStageReadyName: [
    "This is a ready name, and the system shows it in its own words. Write another name.",
    "هاد اسم جاهز، والنظام بيعرضه بكلماته هو. اكتب اسم ثاني.",
  ],
  SetStageHideTitle: ["Hide this stage?", "تخبّي هالمرحلة؟"],
  SetStageHideNote: [
    "It will not be offered on the web any more. Leads already in it stay in it, and you can show it again any time.",
    "ما بتنعرض للاختيار عالويب بعدها. اللي فيها بضلوا فيها، وبتقدر ترجّعها بأي وقت.",
  ],
  SetStageMoveNote: ["The leads page keeps its own order.", "صفحة المهتمين إلها ترتيبها، ما بيتغيّر."],
  SetStageColour: ["Change colour", "غيّر اللون"],
  SetStageColourTitle: ["Choose a colour", "اختار لون"],
  SetStageColourNote: ["The leads page does not use this colour.", "صفحة المهتمين ما بتستعمل هاللون."],
  SetStageColourLabel: ["Colour", "اللون"],
  SetStageColourOk: ["Save the colour", "احفظ اللون"],
  SetStageColourSaved: ["The colour of {name} changed.", "تغيّر لون {name}."],
  SetColourNow: ["As it is now", "زي ما هو هلأ"],
  SetColourBrick: ["Brick", "طوبي"],
  SetColourAmber: ["Amber", "برتقالي"],
  SetColourGreen: ["Green", "أخضر"],
  SetColourGrey: ["Grey", "رمادي"],

  // Lead sources
  SetSourcesTitle: ["Lead sources", "من وين بيجوا المهتمين"],
  SetSourcesNote: ["The choices for a new lead on the web.", "الخيارات لما تضيف مهتم عالويب."],
  SetSourcesFailed: ["The lead sources could not be loaded.", "ما قدرنا نجيب مصادر المهتمين."],
  SetSourcesAllHidden: [
    "All sources are hidden, so nobody can add a lead by hand on the web. Show at least one.",
    "كل المصادر مخبّاية، فما حدا بقدر يضيف مهتم بإيده عالويب. رجّع واحد عالأقل.",
  ],
  SetSourcesEmptyTitle: ["No sources here yet", "ما في مصادر هون لسا"],
  SetSourcesEmptyNote: [
    "The web already offers the ready list. Put it here to change it, or add your own: then only yours are offered.",
    "الويب هلأ بيعرض القائمة الجاهزة. حطها هون لتغيّر فيها، أو ضيف من عندك وساعتها ببيّن اللي ضفته بس.",
  ],
  SetSourcesUseReady: ["Use the ready list", "حط القائمة الجاهزة"],
  SetSourceAdd: ["Add a source", "ضيف مصدر"],
  SetSourceAddTitle: ["Where do they come from?", "من وين بيجوا؟"],
  SetSourceLabel: ["Name of the source", "اسم المصدر"],
  SetSourceExample: ["Example: radio ad", "مثال: إعلان راديو"],
  SetSourceRenameTitle: ["Rename this source", "غيّر اسم المصدر"],
  SetSourceRenameNote: ["Leads already saved keep the old name.", "المهتمين المسجّلين من قبل بضل عندهم الاسم القديم."],
  SetSourceHiddenNow: ["It is not offered when adding a lead.", "ما بينعرض لما تضيف مهتم."],
  SetSourceHideNote: [
    "It will not be offered when adding a lead. Leads that came from it keep it, and you can show it again any time.",
    "ما بينعرض بعدها لما تضيف مهتم. اللي إجوا منه بضل مكتوب عندهم، وبتقدر ترجّعه بأي وقت.",
  ],
  SetSourceLastShown: [
    "It is the only one shown: after this nobody can add a lead by hand on the web until you show another.",
    "هاد الوحيد المبيّن: بعدها ما حدا بقدر يضيف مهتم بإيده عالويب لحد ما ترجّع واحد.",
  ],
  SetSourceDeleteNote: [
    "Leads that came from it keep its name. It leaves this list for good; if you may need it again, hide it instead.",
    "اللي إجوا منه بضل اسمه مكتوب عندهم. بس بروح من هالقائمة نهائياً، وإذا ممكن ترجع تحتاجه، خبّيه أحسن.",
  ],
  SetSourceDeleteLast: [
    "Leads that came from it keep its name. It is the last one here: after this the web offers the ready list again.",
    "اللي إجوا منه بضل اسمه مكتوب عندهم. وهو آخر واحد هون: بعدها الويب برجع يعرض القائمة الجاهزة.",
  ],

  // Valuation companies
  SetValuersTitle: ["Valuation companies", "شركات تقدير السيارات"],
  SetValuersNote: ["The companies you ask what a car is worth.", "الشركات اللي بتسألها قديش بتسوى السيارة."],
  SetValuersOnlyHere: [
    "For now this list is only for your own record. Recorded car values name the finance company, not a company from here.",
    "هلأ هالقائمة للتسجيل عندك بس. تقديرات السيارات المسجّلة مكتوب عليها شركة التمويل، مش شركة من هون.",
  ],
  SetValuersFailed: ["The valuation companies could not be loaded.", "ما قدرنا نجيب شركات التقدير."],
  SetValuersEmptyTitle: ["No companies yet", "ما في شركات لسا"],
  SetValuersEmptyNote: ["Add the companies you deal with, or start with the known ones.", "ضيف الشركات اللي بتتعامل معها، أو ابدأ بالمعروفة."],
  SetValuersUseReady: ["Use the known companies", "حط الشركات المعروفة"],
  SetValuerAdd: ["Add a company", "ضيف شركة"],
  SetValuerAddTitle: ["Add a valuation company", "ضيف شركة تقدير"],
  SetValuerLabel: ["Name of the company", "اسم الشركة"],
  SetValuerRenameTitle: ["Rename this company", "غيّر اسم الشركة"],
  SetValuerRenameNote: ["Recorded car values do not change.", "تقديرات السيارات المسجّلة ما بتتغيّر."],
  SetValuerHideNote: [
    "It stays on this page, marked hidden. Recorded car values do not change, and you can show it again any time.",
    "بتضل بهالصفحة ومعلّمة مخبّاية. تقديرات السيارات المسجّلة ما بتتغيّر، وبتقدر ترجّعها بأي وقت.",
  ],
  SetValuerHiddenNow: ["It is kept here, marked hidden.", "محفوظة هون ومعلّمة مخبّاية."],
  SetValuerDeleteNote: [
    "It leaves this list for good. Recorded car values do not change. To keep its name here, hide it instead.",
    "بتروح من هالقائمة نهائياً. تقديرات السيارات المسجّلة ما بتتغيّر. وإذا بدك اسمها يضل هون، خبّيها أحسن.",
  ],
});

export const settingsListsEn = settingsListsMessages.en;
export const settingsListsAr = settingsListsMessages.ar;
