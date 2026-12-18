# Main Chat

User list:
- Should show online users from now;
  - Then from last 10 minutes, last 1 hour, last 6 hours and last 24 hours;
    - each list should exclude users who are already at previous list.
- User list must include the currently logged in user, who is watching the list from their account.
  - For them, it opens their public channel of their private messages, named:
    - "<username>/"
      - Order of advertisement pane is then influenced strongly by choices of this user.
      - If they open their user chat, they see messages others sent them.
      - If others open it, they see messages they sent.
      - "&whisper", added as separate word, by any user sends private message channel owner can see.
      - "@<username>&avoid" would not show it to this specific user.
      - "@<username>&whisper", written together and separated by whitespace, such as beginning or ending of message, turns off public visibility and makes only the users added in this way, to see the message:
        - "@<username1>&whisper @<username2>&whisper" = "@<username1>@<username2>&whisper"; in both cases:
          - Having single &whisper or other viewer filter in message, makes it from visibly by default, to invisible by default.
          - When it's invisible by default, only selected users see it
      - "@<username>" - notifies specific user of message; their number of incoming messages is added "(<personalmsgcount>)", so it becomes "<msgcount> " + red "(<personalmsgcount>); this hides the special numbers of incoming messages after you last said something.
        - If there are no new personal messages, dark yellow (look for information on yellow below) number, in brackets, is shown the same way and gives number of messages after you last said something.
          - If you did not say something, or it was more than a few hours ago, it becomes more interesting, to see in green and brackets, the number of messages after you last scrolled to the chatbox, or clicked the button to scroll there.
            - If no new messages are given, there is blue number of messages you have never *scrolled into view or left below the view you scrolled into*.
    - Main administrator bot sees the whispers and is able to comment on them, for example if <un> says "@<username>&whisper You are fucking asshole", bot might answer "<un>, please do not whisper <username> that she is an asshole."; the bot could continue this constructively - discuss with other, or rather trusted users based on common scenarios and more advanced bot would understand contracts of users and their jokes, but within degree of some common sense; after discussing the bot could remove the problematic messages or lament further to administrators or do bans, or to make them visible to victim later who wants to confirm something - all these operations are subtle and nuanced, and we start with what standard bots can do, but if the bots are given to gain anything from such abilities, they will be granted (I think it might be today or tomorrow).

At top, the names of two panels should be; be sure to use creative names:
- "AD" panel, which uses all messages in first, and ad messages in second column;
  - we philosophically ask what means advertisement *outside the context of business*, but *inside the context of targeted interest*:
    - this shows good selection of messages;
      - and rotates them intelligently, to first ensure some users have read most prioritized messages, then while ensuring all somewhat active users would see them and the some users, enter the stages of more messages and repetition of important ones.
      - rotation leaves trail, so that while after every while, for each user, a new numbered cycle is developed, user can also go back and forth, either go to history, go back further, or after the last page - to generate new ones going even further.
  - This tab is definitely called "AD", and it has left and right panels:
    - Scroll is single for both panels, with two columns vertically aligned to bottom;
      - initially it's scrolled to end.
- "BC" panel, which shows messages in timely order only.
- User actually sees those tabs:
  - "CE / AD" - this shows BC at left, first column, AD at right, second column.
  - "BCE" - this shows only BC and "E" is added to make the button clickably large, thus not abbrevating so much.
  - Advertisement or Anno Domini, "ad" looks like various good and decent things.
  - "BCE" looks like "because", meaning also "before common era" - it means long, boring substance of the ancient history and is used as symbolic metaphor, because I often put file and tab names partially to cathegory of art, altough inside, it might be very systematic. We need not just to say what it is to us, but also to encode the specific implementation with something like code or name, which is not just a common term but behaves similarly to some parallel, metaphor or related terms, to form artistic encoding into identity, id, name.

At the end:
- The fixed part is either
  - user-name and password input with entry button;
  - or message text input with send.
- Below the fixed part:
  - There can be message, it can contain links.
  - When user scrolls up in chat, it disappears; main input bar moves that much down, and stops into permanent and fixed position as soon as everything under has been scrolled away.
  - If it's information message, user can close it with "X" each time it appears, after a few instances of closing it - if it can be remembered, the default message of situation can be permanently disabled after hiding it a few times; user should set "Basic", "Intermediate" or "Advanced", where basic user needs to see each message more times before they gain badge to hide them.
- Before the fixed part:
  - Additional things, such as setting username, appear here;
  - when user has scrolled the aftermessage away, and main message input or login input bar is fixed at bottom, additional scrolling also scrolls all the configuration and other things right connected to it, behind it and away, before all the rest starts passing away under.
 
One scroll scrolls bot left and right columns, but username pane is separate.
- Main site username part should also be separated, and contain usernames as scrollable list.
- Users should be in priority order, first the users which actually said something, even in last 24 hours; the users who said nothing in last 24 hours, if they have been there in last 6 hours for example, will be *after* the users who was there in 24 hours, but said something - for users, who did not, the whole series of now, last 10 minutes etc. repeats;
  - users who *never* said or answered anything (if they did not answer it's even more sure) are initially collapse;
    - anonymous users are also collapsed with them.
    - invisible users are not shown, each user is based on last moment of visibility and it's not visible for users they have banned

At top:
- Channel's icon and name;
  - numbers of users for now, 10 min, 1 hour, 6 hours and 24 hours;
    - I think who are online now or in last 10 minutes, all should be included in number.
    - For the ones in 1 or 6 hours, only the ones who scrolled chat to visibility several times, stopping or using it's button, or kept it long enough;
      - focus test should show they actually gave it some focus.
    - For the ones in 24 hours:
      - they have to have said something visible to user who is currently visiting.
- Humans, Humans or Bots, and Bots - three categories which are visible for currently online users.
- Username and icon of currently logged in user, as well as logout.
- Some averages of their interest, trust and verification levels in terms of users they care about (rate well themselves).
  - If they ban user from their own view, reflexively they are banned on their channels whose content they cannot see;
    - being suspicious about user might make your messages moderated by them in their channel;
      - but user cannot turn their channel completely private and other users might sneak out the lost messages depending on their trust and verification levels.
        - AI, possibly, must establish system of badges for this trust and verification, and let's see what goes well with standards.

We share the rules that nobody is criticized based on nation, race, gender, religion belief or attitude etc., and no suggestions can be made unless asked for:
- We add rule that nobody is judged based on modality of thinking - if associating "up" and "down" with good and bad is criticized in visionary thinking (most of Silicon Valley) by abstract people; if abstract thinkers (Hilbert, based on his heavily abstract math, or Tobias Nipkow (Co-architect of Isabelle/HOL)) are said to be "dry and boring" by spiritual girls; if words like "frequency" or "octave" are seen as necessarily understood, covered and made safe by those who are exceptionally bad in auditory thinking yet unable to shut up - any kind of opinions and suggestions to change such modulus, or any ethical resonance and understanding of better modulus, even slightly helpful attitude could deserve removal of message, ban or permanent ban in those contexts. This is addition to standard criteria, often a common habit - such as person in mathforums found it sufficiently scientific to tell me they do not know what is frequency and octave, and why to use them in context, and thus, for such language use I am banned (from their participiation - real ban from forum appeared later, when I had not actually visited it for some half years).
  - "Understandability" as criterion which is helpful to fools, or "simplicity" as something what makes one see it clearly;
    - they might not also participiate as indicators of scientific simplicity given the complexity origin, and understandability in sense of clear expression;
      - if stupidity is shown as others less academic, strict or scientific;
        - in each case, projecting your fears, hopes and dysfunction can result in ban, especially if others are ethically judged, suggested or demanded improvement.
  - These add-ons are based on common forum and community culture, where many administrators must work in their own offices rather than bringing religions:
    - anything which is up to change, has many natural developments or integration of differences, or which is necessarily unique such as position of birth of exact family lineage and race; I know exceptions such as I got ban from reddit telling clearly that "Spanish culture, also in it's official forms, is this and that." - I made very clever construct to make it *not sound for people who did not penaltize me for being Viking, and did not suggest changes to my Viking and Russian blood to deserve their aid so generous that they already ask people to understand it; I made the phrase such that *instead of attacking Spanish people, I attacked the Spanish cultural archetype*, and *made it insulting for people with archetype which was used against me*; the problem why I could make it look like Racism was: I have been so good friends with so many Spanish that I knew how it would not insult them, for so sure, and how it's kind of invisible. It's a genius-community support, a sacrifice for the higher, to express falsification criteria - but as in Reddit, also in my chat I do not guarantee that the bot does not count it as mere racism because for real, it's not just up to me to resolve - it's a complex, standard analysis not established and not usable for me; this is why the chat is defined "coffee chat", such as Reddit which was easily mockable by making sure it won't hit wrong: the kind of Spanish syndrome which guides Vikings and Russians out of their misunderstanding, is definitely called Spanish Cultural Syndrome and to attack it, is a Racism. I Chose Racism in this case to be free, and especially because those people *naturally hate racism*, they just got their exceptions - and I made sure to have mine, and because of heartfelt presence where *others defined themselves differently for sure*, and *the ignorance how other spanish might look at this type of barbarian*, in sense of *when* was that culture, or *catholic protestant*, in sense of what they *were in force and office*, and in sense of how actually, certain looks got official strength - I could do this thing that to ban me, is for me to collect my pennies and invest to the investor; genius does not need even believable, reasoned stupidity - on this track of where it writes. So here, racist clause has weak falsificability, and several of them, even liberality (=> liberastia), has been criticized based on this evidence.

User is either Active, Inactive or Invisible - the chatbox could change first to automatically, but to choose visibility or invisibility is always up to user; when user sets active or inactive, typically for current moment they know it - they might be scrolling for archive work, or idling with no entries or mouse movement, yet watching carefully; they could watch even non-focused window. Active generally means they want to chat, and inactive means either they don't, or they won't even answer / do it.

Destroy my history should not be main chat button, but go to configuration and be red, dangerous one, perhaps asking for channel name or reentry of something, before it's done in particular or common basin.

<username>/<channelname> - all those channels belong to users, and they can add more parts.
- Channels can be entered if they do not exist; this should replace the current "create channel";
  - They appear in list if anything is said in channel, and their top rank or archiveance should follow the activity in general, and by the user for who this applies.

Channel tabs:
- The AD and BC related tabs are there in all cases.
- "Laegna" and "SpiReason" are tabs on left side, after ADBC selectors, visible if "Laegna" is chosen, which:
  - "Laegna" - shows only rooms starting with reserved name only administrator user could take, "Laegna", such as "Laegna" for Laegna channel, where "/" is optional and here not displayed (for user channel it's optional and given).
    - Under Laegna, rooms such as Laegna/Coffee, can freely be entered.
    - These rooms, anyway, are moderized by admins and subjects, titles, settings not fully in hands of users who first entered.
  - "SpiReason" - shows only "SpiReason" rooms.
    - Also, users can create them.
  - "Cosmos" - shows only "Laegna", "SpiReason", "Cosmos" rooms;
    - rooms under Cosmos are added to Cosmos namespace, but messages in Laegna and SpiReason, if same name exists, is visible:
      - Cosmos/Hobbies - entering this room and making a statement creates it in Cosmos, statement appears under Cosmos; #laegna or #spireason codes would redirect it to same-named room #Laegna or #SpiReason, and it appears in Cosmos anyway.
      - Messages in Cosmos are not visible under Laegna or SpiReason.
      - If anything is said under Laegna/Hobbies, or SpiReason/Hobbies, it's also visible in Cosmos/Hobbies.

"Laegna", "Classic", "All" are tree tabs on right side of tab panel:
- "Laegna" makes "Laegna", "SpiReason" and "Cosmos" appear on left.
- "Classic" makes "Classic", "AI", etc. appear - "Classic" is like "Cosmos" to "AI" and other labels which will all be Laegna-SpiReason work which is fully Latin-Classic based, or whose such branch is discussed.
- "All" makes "Cosmos" select all classic and all laegna centers at the same time;
  - while "Laegna", "SpiReason" and currently just "AI" can be chosen.

Both Laegna and Classic have these small number of main names:
- Yet, if they are chosen, tabs contain 1-2 selections but left panel should contain main channels, expansible, before the usernames.

---

Yellow color is mentioned in this text, but it should be readable on white, and could be reddish;

Google AI:

# Readable Yellow Color Codes for Text on White Backgrounds

Pure yellow (`#FFFF00`) is nearly invisible on a white background (`#FFFFFF`), yielding a contrast ratio of just **1.07:1**. To ensure yellow text is legible and accessible on white, the hue must shift toward deep gold, ochre, or mustard to meet the **WCAG AA accessibility standard of at least 4.5:1** for normal body text.

## Accessible Yellow Text Codes (on `#FFFFFF`)

| Shade Name | Hex Code | RGB | Contrast Ratio | Best Use Case |
| :--- | :--- | :--- | :--- | :--- |
| **Ochre Yellow** | `#8F6700` | `rgb(143, 103, 0)` | **5.11:1** (AA) | Headings, links, and standard UI text |
| **Deep Marigold** | `#946300` | `rgb(148, 99, 0)` | **5.19:1** (AA) | Warm, slightly orange-tinted accents |
| **Amber Gold** | `#8A6500` | `rgb(138, 101, 0)` | **5.33:1** (AA) | Clean body copy and badges |
| **Dark Goldenrod** | `#856404` | `rgb(133, 100, 4)` | **5.49:1** (AA) | Warning alerts (standard Bootstrap warning text) |
| **Warm Bronze Yellow** | `#7D5E00` | `rgb(125, 94, 0)` | **6.05:1** (AA) | Small text and dense paragraphs |
| **Mustard Brown-Yellow** | `#7A5900` | `rgb(122, 89, 0)` | **6.45:1** (AA) | Maximum readability while keeping a yellow hue |

## Design Tips for Using Yellow on White

* **Reserve brighter yellows for large text:** For large text (`18pt+` regular or `14pt+` bold), WCAG requires a lower **3.0:1** contrast ratio. In these cases, brighter shades like **Goldenrod (`#DAA520`)** or **Mustard (`#C9A227`)** remain readable.
* **Invert the pairing for vibrant yellow:** If your brand or design requires true bright yellow (`#FFFF00` or `#FFD700`), use it as a **background fill or highlight** paired with black (`#000000`) text—this delivers a crisp **19.55:1** contrast ratio.
* **Verify custom shades:** You can test any custom foreground and background pairing using the [WebAIM Contrast Checker](https://webaim.org).


Two tabs a
