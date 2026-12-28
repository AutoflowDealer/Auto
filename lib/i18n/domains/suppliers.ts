import { supplierNavigationEn, supplierNavigationAr } from "./supplierNavigation";
import { defineBilingualMessages } from "../defineBilingualMessages";

/**
 * Suppliers: names, details, forms and the account of one supplier (SCRUM-887, reworded in SCRUM-1207). The texts of the
 * two pages themselves are in supplierPages.ts. The inline picker keeps its `SupplierPicker*` keys in the vehicles domain.
 *
 * The `ServerError_*` entries translate the refusal codes of convex/suppliers.ts that common.ts does not have.
 */
const suppliersMessages = defineBilingualMessages({
  // Reminders and payments on hold
  SuppliersStmtAttnPayableTitle: ["What we owe them", "اللي علينا إلهم"],
  SuppliersStmtAttnReceivableTitle: ["What they owe us", "اللي عليهم إلنا"],
  SuppliersStmtAttnNone: ["Nothing here has a reminder or is on hold.", "ما في إشي هون إله تذكير أو موقوف."],
  SuppliersStmtAttnStepT3: ["Due within 3 days", "موعده خلال 3 أيام"],
  SuppliersStmtAttnStepDue: ["Its due date has come", "إجا موعده"],
  SuppliersStmtAttnStepOverdue7: ["Late, second reminder", "متأخر، التذكير الثاني"],
  SuppliersStmtAttnStepWeekly: ["Late, weekly reminder", "متأخر، تذكير كل أسبوع"],
  SuppliersStmtAttnHeldDisputed: ["On hold: in dispute, no reminders", "موقوف: عليه خلاف، وما في تذكيرات"],
  SuppliersStmtAttnHeldNoDue: ["On hold: no due date, no reminder", "موقوف: ما إله موعد، وما في تذكير"],
  SuppliersStmtAttnEligibility: ["This shows when a reminder is due, not that it was sent. The two sides stay apart.", "هون بيبيّن إيمتى موعد التذكير، مش إنه انبعت. وكل جهة بتضل لحالها."],
  SuppliersStmtAttnIncomplete: ["This is only part of the list, so there is no count or total.", "هاد جزء من القائمة بس، عشان هيك ما في عدد ولا مجموع."],
  SuppliersStmtAttnBudget: ["We could not read all of it, so no amounts are shown. Try again later.", "ما قدرنا نقراها كلها، عشان هيك ما في مبالغ. جرّب بعدين."],
  SuppliersStmtAttnSplit: ["There is too much here to read in one go, so no amounts are shown.", "في كثير هون وما بينقرا مرة وحدة، عشان هيك ما في مبالغ."],
  SuppliersStmtAttnUnlinked: ["The dealership has older records that are not linked to any supplier. They are not part of this account.", "عند المعرض سجلات قديمة مش مربوطة بأي مورّد. مش محسوبة بهالحساب."],
  SuppliersStmtAttnUnlinkedIncomplete: ["We could not check whether there are records that are not linked to a supplier.", "ما قدرنا نتأكد إذا في سجلات مش مربوطة بمورّد."],
  SuppliersStmtAttnRestricted: ["Supplier amounts are with the accountant and the owner.", "مبالغ الموردين عند المحاسب وصاحب المعرض."],
  SuppliersStmtAttnRecord: ["Record", "السجل"],
  SuppliersStmtAttnNext: ["Next records", "السجلات اللي بعدها"],
  SuppliersStmtAttnPrevious: ["Previous records", "السجلات اللي قبلها"],
  ServerError_SUPPLIER_ATTENTION_UNAVAILABLE: ["The reminders could not be loaded. Try again.", "ما قدرنا نحمّل التذكيرات. جرّب كمان مرة."],
  ServerError_SUPPLIER_STATEMENT_INVALID_TIME: ["Reload the page to use the current date and time.", "حمّل الصفحة من جديد عشان ناخد الوقت الحالي."],

  // The page
  Suppliers: ["Suppliers", "الموردين"],
  SuppliersEdit: ["Edit supplier", "عدّل المورّد"],
  SuppliersDiscardTitle: ["Discard your changes?", "نتجاهل التغييرات؟"],
  SuppliersDiscardBody: ["What you typed has not been saved.", "اللي كتبته لسا ما انحفظ."],
  SuppliersDiscard: ["Discard changes", "تجاهل التغييرات"],
  SuppliersKeepEditing: ["Keep editing", "كمّل التعديل"],
  SuppliersReadOnlyNote: ["You can see suppliers. The accountant or the owner changes them.", "بتقدر تشوف الموردين. التعديل عند المحاسب أو صاحب المعرض."],
  SuppliersGenericError: ["Something went wrong, and nothing was changed. Try again.", "صار خطأ، وما تغيّر إشي. جرّب كمان مرة."],
  SuppliersLoadError: ["The suppliers could not be loaded.", "ما قدرنا نحمّل الموردين."],
  SuppliersReload: ["Try again", "جرّب كمان مرة"],
  SuppliersLoading: ["Loading suppliers…", "عم نحمّل الموردين…"],

  // The list
  SuppliersAdd: ["Add supplier", "ضيف مورّد"],
  SuppliersSearchLabel: ["Search suppliers", "دوّر على مورّد"],
  SuppliersSearchPlaceholder: ["Name, other name or tax number", "الاسم، اسم ثاني، أو الرقم الضريبي"],
  SuppliersSearchHint: ["Type another name in full. At most 25 are shown.", "الاسم الثاني اكتبه كامل. بنعرض 25 بالكثير."],
  SuppliersFilterLabel: ["Which suppliers", "أي موردين"],
  SuppliersFilterActive: ["Current", "الحاليين"],
  SuppliersFilterInactive: ["Stopped", "الموقوفين"],
  SuppliersFilterAll: ["All", "الكل"],
  SuppliersColTaxId: ["Tax number", "الرقم الضريبي"],
  SuppliersStatusInactive: ["Stopped", "موقوف"],
  SuppliersSharedIdentity: ["Same legal entity as another supplier", "نفس الجهة القانونية لمورّد ثاني"],
  SuppliersEmptyTitle: ["No suppliers yet", "ما في موردين لسا"],
  SuppliersEmptyBody: ["Add the first one. It does not need a car.", "ضيف أول واحد. ما بيحتاج سيارة."],
  SuppliersEmptyBodyReadOnly: ["The accountant or the owner adds them.", "المحاسب أو صاحب المعرض بيضيفهم."],
  SuppliersNoMatch: ["No supplier matches.", "ما في مورّد مطابق."],
  SuppliersLoadMore: ["Show more", "اعرض أكثر"],
  SuppliersSearchTruncated: ["These are the first {count}. There are more, so type more of the name.", "هدول أول {count}. في غيرهم، فاكتب أكثر من الاسم."],
  SuppliersSearchTruncatedNoMatch: [
    "The search stopped before it finished, so there may still be a match. Type more of the name or change the filter.",
    "البحث وقف قبل ما يخلص، فيمكن يكون في مورّد مطابق. اكتب أكثر من الاسم أو غيّر التصفية.",
  ],

  // Fields
  SuppliersFieldDisplayName: ["Display name", "الاسم الظاهر"],
  SuppliersFieldLegalName: ["Legal name (optional)", "الاسم القانوني (اختياري)"],
  SuppliersFieldPhone: ["Phone (optional)", "التلفون (اختياري)"],
  SuppliersFieldEmail: ["Email (optional)", "الإيميل (اختياري)"],
  SuppliersFieldAddress: ["Address (optional)", "العنوان (اختياري)"],
  SuppliersFieldTaxId: ["Tax number (optional)", "الرقم الضريبي (اختياري)"],
  SuppliersFieldTaxJurisdiction: ["Country of the tax number", "بلد الرقم الضريبي"],
  SuppliersTaxJurisdictionHint: ["Two letters, for example JO. Needed when there is a tax number.", "حرفين، مثل JO. مطلوب إذا في رقم ضريبي."],
  SuppliersCancel: ["Cancel", "إلغاء"],

  // Adding one
  SuppliersCreateTitle: ["Add a supplier", "ضيف مورّد"],
  SuppliersCreateDescription: ["This name shows on cars and payments. A tax number keeps the same supplier from being added twice.", "هالاسم بيظهر على السيارات والدفعات. والرقم الضريبي بيمنع تكرار نفس المورّد."],
  SuppliersCreateSubmit: ["Add supplier", "ضيف المورّد"],
  SuppliersCreating: ["Adding…", "عم نضيف…"],
  SuppliersCreated: ["Supplier added.", "انضاف المورّد."],

  // One that looks the same
  SuppliersDupTitle: ["There is already one like this", "في مورّد بيشبهه"],
  SuppliersDupHint: ["If it is the same one, open it. Confirm only if this is really someone else.", "إذا هو نفسه، افتحه. وأكّد بس إذا هاد فعلاً غيره."],
  SuppliersDupOpenExisting: ["Open existing supplier", "افتح المورّد الموجود"],
  SuppliersDupConfirmDistinct: ["This is a different supplier", "هاد مورّد غيره"],
  SuppliersDupReason_SAME_NAME: ["Same name", "نفس الاسم"],
  SuppliersDupReason_ALIAS: ["Matches one of its other names", "نفس واحد من أسمائه الثانية"],
  SuppliersDupReason_CLOSE_NAME: ["Similar name", "اسم قريب"],
  SuppliersDupReason_TAX_ID: ["Same tax number", "نفس الرقم الضريبي"],
  SuppliersDupReason_UNKNOWN: ["Might be the same", "ممكن يكون نفسه"],

  // The same tax number
  SuppliersLegalTitle: ["This tax number belongs to another supplier", "هالرقم الضريبي لمورّد ثاني"],
  SuppliersLegalBody: ["Open that supplier, or correct the number.", "افتح هداك المورّد، أو صحّح الرقم."],
  SuppliersLegalOpenExisting: ["Open the existing supplier", "افتح المورّد الموجود"],
  SuppliersLegalShareIntro: ["If this is another branch or trade name of the same company, you can say so. It stays a supplier of its own.", "إذا هاد فرع ثاني أو اسم تجاري ثاني لنفس الشركة، بتقدر تقول هيك. وبيضل مورّد لحاله."],
  SuppliersLegalShareReason: ["Why is it the same company?", "ليش هي نفس الشركة؟"],
  SuppliersLegalShareSubmit: ["Record it as the same company", "سجّله كنفس الشركة"],
  SuppliersSharedOf: ["Same company as another supplier:", "نفس الشركة لمورّد ثاني:"],

  // Changing one
  SuppliersBack: ["All suppliers", "كل الموردين"],
  SuppliersEditSubmit: ["Save changes", "احفظ التغييرات"],
  SuppliersSaving: ["Saving…", "عم نحفظ…"],
  SuppliersUpdated: ["Supplier updated.", "تعدّل المورّد."],
  SuppliersNameReason: ["Why does the name change?", "ليش عم تغيّر الاسم؟"],
  SuppliersNameReasonHint: ["The name is already on older papers, so the reason is kept.", "الاسم موجود على ورق قديم، عشان هيك بنحفظ السبب."],
  SuppliersNameReasonRequired: ["Write why the name changes.", "اكتب ليش الاسم عم يتغيّر."],
  SuppliersDisplayNameRequired: ["Write a name.", "اكتب اسم."],
  SuppliersVersionConflictTitle: ["Someone else changed this supplier", "حدا ثاني عدّل هالمورّد"],
  SuppliersVersionConflictBody: ["Your changes were not saved. Load the newest details, then make them again.", "تعديلك ما انحفظ. حمّل آخر المعلومات وعيد التعديل."],
  SuppliersVersionConflictReload: ["Load the newest details", "حمّل آخر المعلومات"],
  SuppliersDeactivatedReason: ["Reason: {reason}", "السبب: {reason}"],

  // Other names
  SuppliersAliasesTitle: ["Other names", "أسماء ثانية"],
  SuppliersAliasesHint: ["If you write it two ways, add the second one so search finds it.", "إذا بتكتبه باسمين، ضيف الثاني عشان البحث يلاقيه."],
  SuppliersAliasLabel: ["Another name", "اسم ثاني"],
  SuppliersAliasAdd: ["Add the name", "ضيف الاسم"],
  SuppliersAliasAdded: ["Name added.", "انضاف الاسم."],
  SuppliersAliasRetire: ["Stop using", "وقّف استعماله"],
  SuppliersAliasRetireLabel: ["Stop using the name {alias}", "وقّف استعمال الاسم {alias}"],
  SuppliersAliasRetired: ["Not used", "مش مستعمل"],
  SuppliersAliasRetiredToast: ["The name is no longer used.", "وقف استعمال الاسم."],
  SuppliersAliasEmpty: ["No other names.", "ما في أسماء ثانية."],

  // Stopping and starting again
  SuppliersDeactivate: ["Stop working with them", "وقّف التعامل معه"],
  SuppliersReactivate: ["Work with them again", "رجّع التعامل معه"],
  SuppliersDeactivateTitle: ["Stop working with this supplier?", "نوقّف التعامل مع هالمورّد؟"],
  SuppliersDeactivateBody: [
    "They are not deleted. New cars cannot be bought from them, and what is open on their account can still be settled.",
    "ما بينمسح. ما بتقدر تجيب منه سيارات جديدة، وحسابه بيضل مفتوح لحد ما يتسكّر.",
  ],
  SuppliersDeactivateReason: ["Why?", "ليش؟"],
  SuppliersDeactivateReasonRequired: ["Write why.", "اكتب السبب."],
  SuppliersDeactivateConfirm: ["Stop working with them", "وقّف التعامل"],
  SuppliersDeactivated: ["The supplier is stopped.", "توقّف التعامل مع المورّد."],
  SuppliersReactivateTitle: ["Work with this supplier again?", "نرجّع التعامل مع هالمورّد؟"],
  SuppliersReactivateBody: ["You can buy new cars from them again.", "بيصير فيك تجيب منه سيارات جديدة."],
  SuppliersReactivateConfirm: ["Work with them again", "رجّع التعامل"],
  SuppliersReactivated: ["The supplier is back.", "رجع التعامل مع المورّد."],
  SuppliersWorking: ["Saving…", "عم نحفظ…"],

  // Refusals of convex/suppliers.ts (codes not translated elsewhere)
  ServerError_REGISTRY_NOT_INITIALISED: [
    "The supplier register has not been set up for this organization yet. Nothing was changed. Contact support.",
    "لم يتم إعداد سجل الموردين لهذه المنشأة بعد. لم يتم تغيير أي شيء. تواصل مع الدعم.",
  ],
  ServerError_REGISTRY_CORRUPT: [
    "The supplier register needs repair. Nothing was changed. Contact support.",
    "سجل الموردين يحتاج إلى إصلاح. لم يتم تغيير أي شيء. تواصل مع الدعم.",
  ],
  ServerError_SUPPLIER_LEGAL_IDENTITY_EXISTS: [
    "A supplier with this tax id and jurisdiction already exists.",
    "يوجد مورّد بهذا الرقم الضريبي وبلد الإصدار.",
  ],
  ServerError_SUPPLIER_DUPLICATE_CANDIDATES: [
    "Similar suppliers exist. Confirm this is a different supplier, or use the existing one.",
    "يوجد موردون مشابهون. أكّد أن هذا مورّد مختلف أو استخدم المورّد الموجود.",
  ],
  ServerError_SUPPLIER_CANDIDATES_OVER_CAP: [
    "Too many similar suppliers to confirm at once. Make the name or tax id more specific.",
    "عدد الموردين المشابهين كبير جداً للتأكيد دفعة واحدة. اجعل الاسم أو الرقم الضريبي أكثر تحديداً.",
  ],
  ServerError_SUPPLIER_SHARED_IDENTITY_MISMATCH: [
    "A shared legal identity needs another supplier with the same tax id and jurisdiction, and that supplier must not itself share another's identity.",
    "الهوية القانونية المشتركة تتطلب مورّداً آخر بالرقم الضريبي وبلد الإصدار نفسيهما، على ألا يشترك هو نفسه في هوية مورّد آخر.",
  ],
  ServerError_SUPPLIER_SHARED_IDENTITY_IN_USE: [
    "Other suppliers share this supplier's legal identity, so its tax id cannot change.",
    "يشترك موردون آخرون في الهوية القانونية لهذا المورّد، لذلك لا يمكن تغيير رقمه الضريبي.",
  ],
  ServerError_SUPPLIER_REASON_REQUIRED: ["A reason is required.", "السبب مطلوب."],
  ServerError_SUPPLIER_VERSION_CONFLICT: [
    "This supplier was changed by someone else. Reload it and try again.",
    "غيّر شخص آخر هذا المورّد. أعد تحميله وحاول مرة أخرى.",
  ],
  ServerError_SUPPLIER_IDEMPOTENCY_CONFLICT: [
    "This request was already used for a different supplier. Close the form and start again.",
    "سبق استخدام هذا الطلب لمورّد مختلف. أغلق النموذج وابدأ من جديد.",
  ],
  ServerError_SUPPLIER_ALREADY_INACTIVE: ["This supplier is already inactive.", "هذا المورّد غير نشط بالفعل."],
  ServerError_SUPPLIER_ALREADY_ACTIVE: ["This supplier is already active.", "هذا المورّد نشط بالفعل."],
  ServerError_SUPPLIER_INVALID_INPUT: [
    "Check the entered details. A tax jurisdiction must be a two-letter country code and needs a tax id, and text fields have length limits.",
    "تحقق من البيانات المدخلة. يجب أن يكون بلد الإصدار الضريبي رمز دولة من حرفين ويتطلب رقماً ضريبياً، وللحقول النصية حدود طول.",
  ],
  ServerError_SUPPLIER_IDENTITY_UNRESOLVED: [
    "This record has no linked supplier yet. Link it to a supplier first.",
    "هذا السجل غير مرتبط بمورّد بعد. اربطه بمورّد أولاً.",
  ],
  ServerError_SUPPLIER_NO_CHANGE: ["There is nothing to change.", "لا يوجد ما يُغيَّر."],
  ServerError_SUPPLIER_ALIAS_EXISTS: [
    "This supplier already has that alias.",
    "لدى هذا المورّد هذا الاسم المستعار بالفعل.",
  ],
  ServerError_SUPPLIER_ALIAS_LIMIT: [
    "This supplier has reached the maximum number of aliases.",
    "بلغ هذا المورّد الحد الأقصى لعدد الأسماء المستعارة.",
  ],
  ServerError_SUPPLIER_ALIAS_ALREADY_RETIRED: ["This alias is already retired.", "هذا الاسم المستعار موقوف بالفعل."],

  // The account (SCRUM-869). The two sides are separate regions; nothing is netted.
  SuppliersStmtTitle: ["Open accounts", "الحسابات المفتوحة"],
  SuppliersStmtNoNetNote: ["One side is never taken off the other. Each is paid on its own.", "ما بننقّص وحدة من الثانية. كل جهة بتندفع لحالها."],
  SuppliersStmtPayableTitle: ["We owe them", "علينا إلهم"],
  SuppliersStmtReceivableTitle: ["They owe us", "عليهم إلنا"],
  SuppliersStmtPayableEmpty: ["There is no open amount we owe them.", "ما في مبلغ مفتوح علينا إلهم."],
  SuppliersStmtReceivableEmpty: ["There is no open amount they owe us.", "ما في مبلغ مفتوح عليهم إلنا."],
  SuppliersStmtScopeNote: ["Older records that are not linked to a supplier are not counted here.", "السجلات القديمة اللي مش مربوطة بمورّد مش محسوبة هون."],
  SuppliersStmtPlanGate: ["Supplier accounts are not part of your plan.", "حسابات الموردين مش ضمن اشتراككم."],
  // SCRUM-902: shown instead of the sourcing lists to a role that holds view:finance without view:cost_price.
  SourcingCostAccessRequired: [
    "Supplier payables and special orders show what each sourced car cost. Your role needs cost-price access as well as finance access to see them. Ask an administrator to update your role.",
    "تعرض مستحقات الموردين والطلبات الخاصة تكلفة كل مركبة مورَّدة. يحتاج دورك إلى صلاحية عرض سعر التكلفة إضافةً إلى صلاحية المالية. اطلب من المسؤول تحديث دورك.",
  ],
  SuppliersStmtLoading: ["Loading the account…", "عم نحمّل الحساب…"],
  SuppliersStmtLoadError: ["The account could not be loaded.", "ما قدرنا نحمّل الحساب."],
  SuppliersStmtIncomplete: ["There is more than we can show here, so there is no total.", "في أكثر من اللي بينعرض هون، عشان هيك ما في مجموع."],
  SuppliersStmtIncompleteBudget: ["We could not read all of it in one go, so there is no total. Try again later.", "ما قدرنا نقراه كله مرة وحدة، عشان هيك ما في مجموع. جرّب بعدين."],
  SuppliersStmtKindPayable: ["For a car", "عن سيارة"],
  SuppliersStmtKindReceivable: ["Our share of a sale", "حصتنا من بيعة"],
  SuppliersStmtKindRecovery: ["A cost they pay back", "مصروف بيرجّعوه"],
  SuppliersStmtDue: ["Due", "الموعد"],
  SuppliersStmtNoDueDate: ["No due date", "ما إله موعد"],
  SuppliersStmtDisputed: ["In dispute", "عليه خلاف"],
  SuppliersStmtHistoryPaidTitle: ["Paid to them", "دفعنا إلهم"],
  SuppliersStmtHistoryReceivedTitle: ["Received from them", "وصلنا منهم"],
  SuppliersStmtHistoryPaidEmpty: ["No payment to them is recorded here yet.", "لسا ما في دفعة إلهم مسجّلة هون."],
  SuppliersStmtHistoryReceivedEmpty: ["No payment from them is recorded here yet.", "لسا ما في دفعة منهم مسجّلة هون."],
  SuppliersStmtHistoryTotalPaid: ["Total paid", "مجموع اللي دفعناه"],
  SuppliersStmtHistoryTotalReceived: ["Total received", "مجموع اللي وصلنا"],
  SuppliersStmtHistoryOf: ["of", "من"],
  SuppliersStmtHistorySettled: ["Paid in full", "اندفع كله"],
  SuppliersStmtHistoryPartly: ["Partly paid", "اندفع جزء منه"],
  SuppliersStmtHistoryLastChange: ["Last change", "آخر تغيير"],
  SuppliersStmtHistoryClaimTotal: ["The whole amount was", "المبلغ كله كان"],
  SuppliersStmtReconOk: ["What was paid to them matches the books.", "اللي اندفع إلهم مطابق للدفاتر."],
  SuppliersStmtReconDiffers: ["What was paid to them does not match the books. The accountant should look at it.", "اللي اندفع إلهم مش مطابق للدفاتر. لازم المحاسب يراجعه."],
  SuppliersStmtReconUnavailable: ["We could not check", "ما قدرنا نتأكد"],
  SuppliersStmtReconReasonOverLimit: ["there are too many records to check in one go", "في سجلات كثير وما بتنفحص مرة وحدة"],
  SuppliersStmtReconReasonPending: ["some entries are still being written", "في قيود لسا عم تتسجّل"],
  SuppliersStmtReconReasonNoAccount: ["the account is missing from the books", "الحساب مش موجود بالدفاتر"],
  SuppliersStmtReconReasonInconsistent: ["one entry in the books does not add up", "في قيد بالدفاتر مش مظبوط"],
  SuppliersStmtReconSubledger: ["Paid, by this account", "المدفوع حسب هالحساب"],
  SuppliersStmtReconLedger: ["By the books", "حسب الدفاتر"],
  SuppliersStmtReconCreditNote: [
    "Only payments are checked. The books do not keep what is owed for each supplier, and this does not notice an overpayment.",
    "بنفحص الدفعات بس. الدفاتر ما بتفصّل اللي علينا لكل مورّد، وهالفحص ما بيكشف إذا دفعنا أكثر من اللي علينا.",
  ],
  SuppliersStmtReconOpeningNote: ["Records from before the system that are not checked: {count}.", "سجلات من قبل النظام مش مشمولة بالفحص: {count}."],
  SuppliersStmtHistoryInferred: ["From an old record marked as paid. It has no payment details.", "من سجل قديم مكتوب عليه مدفوع. ما إله تفاصيل دفعة."],
  SuppliersStmtHistoryUnverified: [
    "Amounts received that are not in the books yet: {count}. We cannot show them, so there is no total.",
    "مبالغ وصلت ولسا مش بالدفاتر: {count}. ما بنقدر نعرضها، عشان هيك ما في مجموع.",
  ],
  SuppliersStmtHistoryReceivedScope: ["Only what the supplier paid. A customer's deposit is not counted.", "بس اللي دفعه المورّد. عربون العميل مش محسوب."],
  SuppliersStmtTotalUnavailable: ["No total: we could not read all of it", "ما في مجموع: ما قدرنا نقراه كله"],
});

export const suppliersEn = { ...suppliersMessages.en, ...supplierNavigationEn };
export const suppliersAr = { ...suppliersMessages.ar, ...supplierNavigationAr };
