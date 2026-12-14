My second task now went to Claude Sonnet of Anthropic:

> AbacusAI made your commit with it's last 60 credits - 20 are left, but originally there were 2000 so with twenty I do nothing at all. Now we have to continue.
> 
> It made a solid basin, but it could not add advanced features - it made most of the system with first 1000 credits, then could not fix or properly detect even it's most blatant bugs with rest 1000; by which I think the scope grew over it's complexity borders - be those context window of the free version, some capability of the free model, or even borders more universal to it. So the 2000 credits were what they were - it's mostly, the complexity limit of a single project. I think I had already spent some 400 credits for something else or testing, so perhaps it was even less ..at 1000 it became slow.
> 
> Include this all also in documentation, but it's not critical to update it in first iteration; rather, we continue this activity later in several steps, and I "continue" if your credits run out. Other chats to be continued are paused until our chat works.
> 
> Now, which are the updates:
> 
> * It's supposed that every person has "Interesting", "Trusted" and "Verified" positive bits, which are I Ching hexagram of three lines - set interesting to study that person; set trusted if you think they are real; set verified for example after meeting or ensuring they are real person behind X, your authoritative goal - even if you do not get the person's name. "Boring", "Suspected" (= Reported) and "Malicious" (= Violation / Violator) are bits towards yin. I Ching hexagram from bottom up is 6 lines: 6. Verified, 5. Trusted, 4. Interesting (identified by being true, where false is unknown, this is the goal logic of upper trigram); 3. Boring, 2. Suspected and 1. Malicious go downwards and they are set if false, unset if true, so by default 1 to 3 are true and 4 to 6 are false, which are their non-set or null states.
>    * For users and posts, Hugging Face model or OpenAI could check for malicious users; if they set "Malicious", it can be enforced or just set, depending on whether it's the law or something which users should check. Administrators could check malicious posts if user reports back, in later versions which is not critical and needs to be planned properly because is an ambigious feat (for example which are examples of other systems?). OpenAI could also set favourable bits, but these are not enforced but suggested.
>    * It should be able to set a list of power users by their e-mails in environment vars, and enable them to set other power users by their "verified", "trusted" bits which make "Set as power user" - power users are not administrators like them, and only the first e-mail in the list can set administrators, they cannot share that right; "interesting" bit is not enabling this.
>    * All users can set all 6 bits of posts, and setting them appears in two groups - "Awards" and "Reports" buttons appear after each post and user; if you set them for your own posts and user, for example you can set yourself boring to not compete with others - this becomes "Ambition" and your ambition and chat message ambition is shown; you can set bits for your message before posting - ambition can enable AI prioritizer to prioritize your messages because if it decides to show only one in current view, it shows the "interesting" one or one you trust and verified yourself.
>    * Other, Hugging Face AI bot can set the 6 bits, because we add one bot - there is the "Metapower" administrator bot, which represents OpenAI or Hugging Face cencorships and can enforce messages to disappear, or to appear at prioritized position - they can make up to one message prioritized. They can emit message such as "Read about gender equality rules in chats: <link>" and set it prioritized for some time; they can not set over 2 messages prioritized at the same time because it hides the discussion; rather they can take some 50 pixels and have to combine the rest to link. We will program this feature later and *it's also able to detect if users themselves post such messages*.
>    * The main bot can also prioritize messages, as well as power users and administrators can give heavy rates.
>    * Notice as the person has rated other persons and messages enough, their rated people's ratings especially the ones which fit theirs, become balanced with system's ratings or predefinitions, so that their list of administrators and power users can become different. Some things, yet, are enforced - either important censorship news or Laegna-SpiReason news, which cannot be but *is* the actual topic of conversation and mandatory; they can clone the chat to their own site on their own topic or topicless state, if they want common chat.
> 
> 
> Critical bug and make this a first iteration:
> 
> * Right now, I can already post messages and I see them, but I do not see messages of others.
> * Intented use was that when you enter, the prioritized messages appear. System does not prioritize them now: can you fix this behaviour and set that prioritization sets the *order* of messages, not the *filter*, and gives them with time.
>    * User's thumbnail who posted also does not appear before each message, which needs fixing.
> * There should be second tab where last messages are which were posted last:
>    * Make sure the second tab is there, with whole conversation in calendary order.
>    * Also, the first tab should show messages in calendar order on left side, and messages in priority order on right side.
* Add the priority order:
   * Malicious bit actually removes the post - metabot's assertment is enforced, administrators can set the bit and if power users set it, it gets some maliciousness score. Bits, in this end calculation, become scores - 6 bits become 6 floating point scores, and the numbers should be scopes of 4 such as $4^{score}$, not linear number, and actual score should be shown by combining them in way that minus three levels are relative to $H_{ext}$ down from external collapse projected to zero and below; $H_{int}$ continues to positive zone. In this, try to find nice number from -10 to 10, projecting 0 to 5 and 0 to -5 linearly, and 5 to 10 and -5 to -10 in exponent-linearized way, and making the scale symmetric to -2 to 2, which are linearization's internal measure later multiplied by 5 - because in -2 to 2 it's symmetric, but -10 to 10 make calculation complex. This score could be calculated for posts and users.
* Each user sees the common 6 scores in one color, personalized 6 scores in another color, and enforced 6 bits in last color - either set as priority to appear in end of prioritized que, or set as filtered out but still visible to administrators or even superusers - this probably needs another AI discussion to decide that, where *the administrator AI can set it to be visible for some users*, maybe even *given their context* for example the malicious user reported back to this administrator and he went to verify some AI wrong - for example reported for this kind of crime, but actually misunderstood as solution was right there. The administrator can specify this to the AI, and instruct user further, and maybe they remove the user ban but keep the post ban, maybe they require rephrasing, etc.

---

It did not fix all bugs in first go so I added:

> Notice also - I should remain logged in in all three interfaces, neocities and it's /chat should use iframe so the cache should be shared by each, once I log in. Log off should be possible, and for logged in users they should be able to choose their status - visible, invisible, active.
> 
> "a few from each" - this button is currently statically on, but it should be possible to see prioritized messages at end on second column or right tab of the chat view, and same content in time-ordered manner in first column at left, this button should disappear.
> 
> To log off, user can click button.
> 
> My name was not set from last session, altough when I did set it it remembered the image - name and picture should be permanently there after setting them, and influence all one's messages.
> 
> One should be able to set their unique username and change it later, so that it changes for all messages, and refer to other users. If they enter e-mails in main room, those appear non-encrypted only to their interesting, trusted or verified other users.
> 
> Users can set up their own chat rooms *and remove them*, but those rooms must have "username/" prefix. Username is optional, but necessary to create such rooms. One can start private chat, and invite other users, and when open - it appears in place of "condenced", priority-bottom-up-ordered screen, so it gets tabs. Main chatroom has tabs for rooms one opened and chatrooms are linkable.
> 
> User *can* create chatrooms not owned by them, but everybody can set topic and icon of such rooms. AI must be able to set subtopic and keep a little wiki page with links and other data associated with each chatroom or private chat. Metabot AI can close private chats which contain threats etc., and report the incidents to administrators or we can find out, where, later.
> 
> Make sure people can talk - are the messages saved in database? I saw number along my name of invisible messages I posted so I think so. I said *it's critical that we can already chat, and make it work, so the most critical thing is to remove the **enforced filters** and make all messages in timely order appear at initial view, and fill all the chat space in "Realtime" tab which must be second tab after "Selection" tab, which contains both realtime view and significant-at-bottom view*.
> 
> Signinicant-at-bottom view should have "x" for every message, which marks it read and moves upwards so that it's not at straight end, but *does not make it disappear or go higher from it's group*, rather it's *not highlighted but at it's normal priority position after reading, for finding in it's general importance-group rather than it's specific outstanding importance*.

Now I'm out of credits again and we need to wait until 4:30, which is 4 hours 45 minutes, until new credits are added and it starts this task. I also have to click "continue" so it's approximate, but uses approximately the same credits anyway - I don't know exactly the free credit system.
