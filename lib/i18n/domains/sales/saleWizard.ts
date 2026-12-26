import { defineBilingualMessages } from "../../defineBilingualMessages";

/** The new sale wizard's pages (SCRUM-1255): a question for a title, four steps, one main button. */
export const saleWizardMessages = defineBilingualMessages({
  WizManualTerms: ["Company not listed? Enter its terms", "الشركة مش بالقائمة؟ عبّي شروطها بإيدك"],
  WizLowestFirst: ["Lowest monthly payment first", "أقل قسط بالشهر بالأول"],
  WizOffers: ["Finance offers", "عروض التمويل"],
  WizOfferDetails: ["Details and documents", "التفاصيل والأوراق"],
  WizQuoteActions: ["Quote and deposit", "عرض السعر والعربون"],
  WizFinanceNext: ["If the customer agrees, start the finance application", "إذا وافق العميل، ابدأ طلب التمويل"],
  WizCashNext: ["Review the payments before you submit the sale", "راجع الدفعات قبل ما تسجّل البيع"],
  WizOpenNext: ["Continue in the deal", "كمّل بالصفقة"],
  WizReviewCustomer: ["Change customer", "غيّر العميل"],
  WizReviewCarsMissing: ["A car on this quote is unavailable. Check the cars and prices.", "في سيارة بالعرض مش متاحة. راجع السيارات والأسعار."],
  WizReviewCar: ["Change car or price", "غيّر السيارة أو السعر"],
  WizReviewPayment: ["Change payment", "غيّر طريقة الدفع"],
  WizSteps: ["Steps of the sale", "خطوات البيع"],
  WizStepCar: ["Car and price", "السيارة والسعر"],
  WizStepPayment: ["How they pay", "طريقة الدفع"],
  WizStepCustomer: ["Customer", "العميل"],
  WizStepReview: ["Review", "المراجعة"],
  WizStepDone: ["Done", "خلصت"],
  WizStepNow: ["Now", "هلأ"],
  WizStepLater: ["Later", "بعدين"],
  WizContinue: ["Continue", "كمّل"],
  WizLater: ["Close and finish later", "سكّر، وبكمّل بعدين"],

  WizTitleCar: ["Which car, and for how much?", "أي سيارة، وبكم؟"],
  WizTitlePayment: ["How will they pay?", "كيف بدو يدفع؟"],
  WizTitleFinance: ["Which finance company fits?", "أي شركة تمويل بتناسبه؟"],
  WizTitleCustomer: ["Who is it for?", "لمين العرض؟"],
  WizTitleReview: ["Review the quote before you send it", "راجع العرض قبل ما تعطيه للعميل"],
  WizTitleReady: ["The quote is ready", "العرض جاهز"],
  WizTitleUnfinished: ["You have an unfinished quote", "عندك عرض ما خلص"],

  // 1. Car and price
  WizChooseCar: ["Choose the car", "اختار السيارة"],
  WizChooseAnotherCar: ["Choose another car", "اختار سيارة ثانية"],
  WizChangeCar: ["Change", "غيّرها"],
  WizRemoveCar: ["Remove", "شيلها"],
  WizAsking: ["Asking {price}", "معروضة بـ {price}"],
  WizCarUnnamed: ["The chosen car", "السيارة المختارة"],
  WizPriceHint: ["The price in this quote", "السعر بهالعرض"],
  WizCarsTotal: ["Total for the cars", "مجموع السيارات"],
  WizAddCar: ["Add another car", "ضيف سيارة ثانية للعرض"],
  WizSourceCar: ["We do not have it, get it from a supplier", "السيارة مش عنا، جيبها من مورّد"],
  WizMoreCars: ["More cars match. Type to narrow the list.", "في سيارات أكثر. اكتب لتقصّر القائمة."],
  WizCarsLoading: ["Loading the cars…", "عم نجيب السيارات…"],
  WizSourceFailed: ["The car could not be added. Please try again.", "ما قدرنا نضيف السيارة. جرّب مرة ثانية."],
  WizPleaseNote: ["Please note", "انتبه"],
  WizHeld: ["This car is held", "هالسيارة محجوزة"],
  WizHeldNote: [
    "You can still make a quote. Money and finance are refused unless they belong to the deal that holds the car.",
    "بتقدر تعمل عرض سعر. بس ما بتقدر تاخد مصاري عليها أو تقدّم على تمويل، إلا إذا كانت لنفس الصفقة اللي حاجزيتها.",
  ],
  WizLowPriceFinance: [
    "This is only needed if they pay through a finance company.",
    "هالموافقة بنحتاجها بس إذا بدو يدفع عن طريق شركة تمويل.",
  ],
  WizCarMissing: ["Choose the car first.", "اختار السيارة أول."],
  WizPriceMissing: ["Write the price.", "اكتب السعر."],
  WizPriceInvalid: ["This price is not valid. Check the amount.", "هالسعر مش صحيح. راجع المبلغ."],
  WizCheckFailed: [
    "We could not check this car and its price, so you cannot continue yet. Check your connection.",
    "ما قدرنا نفحص السيارة وسعرها، فما بتقدر تكمّل لسا. تأكد من الإنترنت.",
  ],
  WizChecking: ["Checking…", "عم نتأكد…"],
  WizFinanceReadFailed: ["Financing options could not be loaded.", "ما قدرنا نجيب خيارات التمويل."],
  WizDiscardFailed: ["The unfinished quote could not be discarded. Try again.", "ما قدرنا نمسح مسودة عرض السعر. جرّب مرة ثانية."],
  WizNewerDraftKept: ["A newer draft was saved elsewhere and kept.", "في مسودة أحدث انحفظت بمكان ثاني وضلّت محفوظة."],
  WizCustomerSearchFailed: ["Customers could not be loaded. Try a different search.", "ما قدرنا نجيب الزباين. جرّب بحث ثاني."],
  WizClearingDraft: ["Clearing the saved draft…", "عم نمسح المسودة المحفوظة…"],
  WizQuoteDraftCleanupFailed: [
    "The quote was created, but its draft could not be cleared.",
    "انعمل عرض السعر، بس ما قدرنا نمسح مسودته.",
  ],

  // 2. How they pay
  WizCash: ["Cash", "كاش"],
  WizCashNote: [
    "Pays the full {price}, at once or in parts before handover.",
    "بيدفع {price} كامل، مرة وحدة أو على دفعات قبل التسليم.",
  ],
  WizFinance: ["Through a finance company", "عن طريق شركة تمويل"],
  WizFinanceNote: [
    "Pays a first payment and the company pays the rest. We compare the instalments.",
    "بيدفع دفعة أولى، والشركة بتدفع الباقي. بنقارنلك الأقساط.",
  ],
  WizFinanceOneCar: [
    "Finance is for one car. To use it, go back and keep one car in the quote.",
    "التمويل لسيارة وحدة. إذا بدك ياه، ارجع وخلّي سيارة وحدة بالعرض.",
  ],
  WizChosen: ["Chosen", "مختارة"],
  WizPaymentMissing: ["Choose how they will pay.", "اختار كيف بدو يدفع."],
  WizNoPayment: [
    "No way to pay is switched on. The manager can switch one on in the settings.",
    "ما في طريقة دفع مفعّلة. المدير بيقدر يفعّلها من الإعدادات.",
  ],
  WizTermInvalid: [
    "Financing term must be a positive whole number.",
    "مدة التمويل يجب أن تكون عدداً صحيحاً أكبر من صفر.",
  ],
  WizTermTooLong: [
    "This term is unavailable for this finance company. Maximum is {months} months.",
    "مدة التمويل غير متاحة لهذه الشركة. الحد الأقصى {months} شهر.",
  ],
  WizTermUnavailable: [
    "This term is unavailable for this finance company.",
    "مدة التمويل غير متاحة لهذه الشركة.",
  ],
  WizCompanyUnavailable: ["The selected finance company is unavailable.", "شركة التمويل المحددة غير متاحة."],
  WizStatusMissing: [
    "Select at least one customer status before continuing with finance.",
    "اختر حالة عميل واحدة على الأقل قبل متابعة عرض التمويل.",
  ],
  WizStatusRefused: [
    "The selected finance company does not accept the selected customer status.",
    "شركة التمويل المحددة لا تقبل حالات العميل المختارة.",
  ],
  WizLimitExceeded: [
    "The amount is above what this company finances for this car. Raise the first payment or choose another company.",
    "المبلغ أعلى من اللي بتموّله هالشركة لهالسيارة. زيد الدفعة الأولى أو اختار شركة ثانية.",
  ],
  WizApprovalNeeded: [
    "This price needs the manager's approval before a finance quote.",
    "هالسعر بدو موافقة المدير قبل عرض التمويل.",
  ],

  // 3. Customer
  WizChangeCustomer: ["Change", "غيّره"],
  WizCustomerMissing: ["Choose the customer first.", "اختار العميل أول."],

  // 4. Review
  WizNotReady: ["The quote cannot be made yet", "ما بنقدر نعمل العرض لسا"],
  WizGoToStep: ["Go to: {step}", "روح على: {step}"],

  // The unfinished quote
  WizCarryOn: ["Carry on", "كمّل العرض"],
  WizStartAgain: ["Start again", "ابدأ من جديد"],
  WizStartAgainNote: [
    "If you start again, the unfinished quote is deleted.",
    "إذا بدأت من جديد، العرض اللي ما خلص بينحذف.",
  ],
  WizHoldsCar_none: ["No car yet", "بدون سيارة لسا"],
  WizHoldsCar_one: ["One car", "سيارة وحدة"],
  WizHoldsCar_many: ["{n} cars", "عدد السيارات {n}"],
  WizHoldsCash: ["Cash", "كاش"],
  WizHoldsFinance: ["Through a finance company", "عن طريق شركة تمويل"],
  WizHoldsNoPayment: ["Payment not chosen", "طريقة الدفع لسا ما انحددت"],
  WizHoldsCustomer: ["Customer chosen", "العميل محدد"],
  WizHoldsNoCustomer: ["No customer yet", "بدون عميل لسا"],
});
