# SCRUM-1207: the redesigned Instagram and Facebook page

Status: accepted (lane D, 2026-12-24). Risk: HIGH (text sent to customers in the dealership's name, instalment figures shown in public, account connections). Screen only: no function in `convex/` changes.

## Invariant

One press changes one thing. A switch never sends text that is still being written, never overwrites a value that changed elsewhere after the page showed it (as far as the page can see), and never shows a state the server did not confirm. A connection that has not been read is "not known yet", never "not connected".

## Who may do what (unchanged)

| Act | Server function | Allowed |
|---|---|---|
| Read the connections | `socialIntegrations.getConnectionStatus`, `facebookIntegrations.getConnectionStatus` | `view:settings`, on a plan with the social inbox |
| Connect | `createConnectUrl` (both) | owner, on such a plan |
| Choose the Facebook page | `facebookIntegrations.selectFacebookPage` (`validateFacebookPageSelectAuth`) | owner, or a role with `manage:settings`, on such a plan. The page itself still opens for the owner only |
| Disconnect | `disconnect` (both) | owner, on any plan |
| Leads from comments and messages, ready replies, automatic posts | `set…LeadCreationConfig`, `set…AutoReplyConfig`, `setAutoPostEnabled` | owner, on such a plan |
| Smart replies and their texts | `smartReply.setSmartReplyConfig` | owner, on any plan |
| Share new leads among salespeople | `orgSettings.setGeneratedLeadAutoAssignmentEnabled` | owner |

The page stays behind the owner-only guard of `settings/layout.tsx`. The guard is for the reader; the server decides.

## Rules the screen keeps

1. **The server replaces groups, so the page builds each group from what is stored now.** Lead switches, ready replies and smart replies are three groups per save. A switch sends the stored group with that one value changed. It never sends a draft. `setSmartReplyConfig` clears the first payment and the finance company when they are left out, so both are always sent as stored.
2. **A switch moves only when the server answers.** While it saves it cannot be pressed again, and neither can another switch of the same group, because both would be built from the same stored values. A refusal leaves it where it was and says why.
3. **Texts are saved with a button, one row at a time.** Each field remembers the stored value its edit began from. If that value changed elsewhere, nothing is sent, the typed text stays, and the page says what it is now and asks which of the two stays. A saved text is put into the texts of its language as they are stored now, so the others are not touched, and the other language is not sent. A save forgets only the fields it sent: a first payment or company typed before the general reply was chosen stays, and the row says so and offers to drop it.
4. **Ready replies and smart replies are two systems.** The page says which one answers when both are on, as the server decides it, and does not present them as one switch.
5. **Ready replies need at least one text** before they are switched on. The page says so in place of a refusal. Turning the last text off is refused while a switch is on.
6. **An instalment figure needs a finance company.** "Work out the instalment" is saved together with a company and a first payment, in one press, never alone. The first payment is a number from 0 to below 100; an empty one is not 0. A chosen company that is no longer active is shown as such.
7. **A smart reply under a post is public.** `smartReplyVisibility` decides it for every smart reply to a comment, the price and the instalment included, not for the instalment alone. The choice says so before it is saved. Ready replies to comments always show under the post.
8. **Disconnecting asks first** and says what is true: new messages and comments stop, earlier ones stay. Disconnecting Instagram also switches automatic posts off, for Facebook too; disconnecting Facebook does not. The switches for each kind of reply keep their value, and work again after connecting. An older record that only has the one switch per account loses it: `disconnect` sets that one to false. The page cannot tell the two apart, so the dialog asks the owner to check the switches after connecting again. Access is not withdrawn at Meta; the dialog says where to do that.
9. **Connecting leaves the page.** Unsaved text is mentioned before leaving. The result in the address is shown once and removed. Text from the address is never shown as is: anybody can write a link. The page shows its own sentence.
10. **Not in the plan** is found out before the calls that would refuse, and shown as a page with the plan link. It is read from the plan's own gate (`getMySubscription`, `planDetails.gates.socialInbox`), never from the words of a refusal. Somebody whose plan ended while connected can still disconnect. There the status queries refuse, so the account is known only by its stored name: one stored without a name is not shown.
11. **More than one Facebook page** is chosen in a dialog from the pages the server lists.

## Left out because the server does not send it

A dropped connection and since when (the server knows only that keys are stored), the account's type, the time of the last message, and who takes part in sharing new leads. "Connected" therefore says that the account was connected, not that messages arrive. These go to the lane's server ticket (SCRUM-1254).

## Left out, or different from the page before

- The smart choices (general reply or a figure, the finance company, where a reply to a comment shows) and the first payment are saved with Save. Before, a choice was saved when it was made and the first payment when its field was left.
- "Only if the message has a phone number" is hidden while messages do not make leads. It was shown and disabled.
- The two language tabs became both languages side by side, and the one save for all texts became a save per row.
- What Instagram, Facebook or the server says when connecting fails is not shown as it is. The page says in its own words that the account was not connected.

## Accepted limits, for SCRUM-1254

- The server compares nothing, so two saves of one group in the same moment can overwrite each other.
- Disconnecting does not clear the reply switches and does not withdraw access at Meta.
- After the plan ended, leads and automatic replies go on for a connected account: the webhook does not check the plan.
- A cancelled connection can come back to an address that shows no message.
