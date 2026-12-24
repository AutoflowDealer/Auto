# Lead agent reply sentences

**Status: Approved on 2026-12-24.** The owner approved all 17 sentences as they stand ([SCRUM-1179](https://autoflowdealer.atlassian.net/browse/SCRUM-1179) ruling 13, [SCRUM-1180](https://autoflowdealer.atlassian.net/browse/SCRUM-1180)). The agent still runs in shadow mode, and live sending needs a separate owner approval. Any change to the wording of a sentence needs a new approval.

These are the only words the lead agent sends. The rules are in `docs/adr/2026-12-22-lead-agent-replies-directly.md`. Slots in `{braces}` are filled by code from the dealership's data or from validated fields. When a slot has no value, code drops its whole clause and never prints an empty slot. No sentence contains an amount of money.

## How to review

For each row, check three things:

- the Arabic sounds like a polite Jordanian salesperson;
- the English says the same thing;
- nothing in the sentence promises more than the agent can keep.

Write your changes in the Arabic column, or in a comment on the pull request.

## Sentences

| Key | When | Arabic (Jordanian) | English |
| --- | --- | --- | --- |
| `firstContact` | First reply in a conversation | أهلاً وسهلاً فيك! معك المساعد الآلي لـ{dealershipName}. اسألني عن أي سيارة، وإذا حابب تحكي مع حدا من الموظفين اكتبلي "بدي موظف". | Hi, welcome! This is the automated assistant for {dealershipName}. Ask me about any car, and if you'd like to talk to someone from our team, just write "I want a person". |
| `greeting` | A greeting later in the conversation | أهلين فيك، كيف بقدر أساعدك؟ | Hi again, how can I help? |
| `whichCar` | The customer asks about a car and no car is known | على أي سيارة بتسأل؟ ابعتلي صورتها أو نوعها وموديلها وبفيدك. | Which car are you asking about? Send me a photo of it, or its make and model, and I'll help. |
| `available` | The car's status is AVAILABLE | {make} {model} {year} لسّا موجودة عنا وجاهزة للمعاينة. | The {year} {make} {model} is still with us and ready to view. |
| `notAvailable` | The car is not AVAILABLE. A handover follows | للأسف {make} {model} {year} مش متوفرة هلأ. | Sorry, the {year} {make} {model} isn't available right now. |
| `specs` | The customer asks about the car's details | مواصفاتها: الممشى {mileage} كم، اللون {colour}، الجير {transmission}{inspectionClause}. | Its details: {mileage} km, {colour}, {transmission} transmission{inspectionClause}. |
| `inspectionClause` | Inside `specs`, only when the inspection is recorded as passed | ، ومفحوصة | , and it has passed inspection |
| `location` | The customer asks where the showroom is or when it opens | معرضنا في {address}، ودوامنا {hours}. أهلاً فيك بأي وقت. | Our showroom is at {address}, open {hours}. You're welcome any time. |
| `inviteVisit` | After availability or details, when no visit is booked | شو رأيك تيجي تشوفها وتجربها؟ احكيلي أي يوم وأي ساعة بناسبوك. | Would you like to come and see it and take a test drive? Tell me which day and time suit you. |
| `askPhone` | The customer gave a day and time but no phone number | تمام! ممكن رقم تلفونك عشان زميلنا يأكدلك الموعد؟ وإذا ما بتحب، عادي، منأكدلك هون. | Great! Could I have your phone number so a colleague can confirm the appointment? If you'd rather not, that's fine, we'll confirm here. |
| `visitRequested` | The visit request is recorded during working hours | سجّلت طلبك يوم {day} الساعة {time}. زميلنا رح يأكدلك الموعد بأقرب وقت. | I've noted your request for {day} at {time}. A colleague will confirm it shortly. |
| `visitRequestedAfterHours` | The visit request is recorded outside working hours | سجّلت طلبك يوم {day} الساعة {time}. زميلنا رح يتواصل معك الصبح ويأكدلك الموعد. | I've noted your request for {day} at {time}. A colleague will contact you in the morning to confirm it. |
| `visitConfirmed` | A salesperson confirmed the visit | تم تأكيد موعدك يوم {day} الساعة {time} في {dealershipName}. بنستناك! | Your appointment on {day} at {time} at {dealershipName} is confirmed. See you then! |
| `handover` | Price, financing, discount, trade-in, complaint, or an intent the agent did not understand, during working hours | هاد السؤال بجاوبك عليه زميلنا مباشرة، ورح يتواصل معك بأقرب وقت. | A colleague will answer this one directly and will be in touch shortly. |
| `handoverAfterHours` | The same cases, outside working hours | هاد السؤال بجاوبك عليه زميلنا مباشرة، ورح يتواصل معك الصبح أول ما نفتح. | A colleague will answer this one directly and will contact you in the morning when we open. |
| `handoverRequested` | The customer asks for a person | أكيد، حوّلتك لزميلنا ورح يرد عليك بأقرب وقت. | Of course, I've passed you to a colleague who will reply shortly. |
| `commentReply` | Public reply to a comment, before the agent opens the private conversation | بعتنالك رسالة عالخاص. | We've sent you a private message. |

## Slot sources

| Slot | Source |
| --- | --- |
| `{dealershipName}` | The dealership's public name |
| `{make}`, `{model}`, `{year}`, `{colour}`, `{transmission}`, `{mileage}` | The matched vehicle. Code formats `{mileage}` with Western digits and thousands separators |
| `{address}`, `{hours}` | The dealership's published site profile |
| `{day}`, `{time}` | The customer's preferred time, validated by code and written in the customer's language and the dealership's time zone (Asia/Amman by default) |

## Approval

| Reviewer | Date | Result |
| --- | --- | --- |
| The owner (named 2026-12-22) | 2026-12-24 | approved as they stand |
