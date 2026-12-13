# CAMP JP — Security Specification & Threat Model

## 1. Data Invariants
1. **Vote Uniqueness**: Each `{groupId}_{voterId}` document in `/votes` and `/voterReceipts` can only be created once per voter per group when `group.votingStatus == 'open'`. Updates are rejected unless `group.allowVoteChange == true` and the vote belongs to the same `voterId` and `groupId`.
2. **Referential Integrity**: A vote cannot target a participant that does not exist or does not belong to the declared `groupId`.
3. **Result Confidentiality**: `/votes` is readable exclusively by verified administrators. Public `/publishedResults` documents are readable only when `resource.data.published == true`.
4. **Server-Side Tallies**: Clients never submit vote totals; vote counts are tallied from individual `/votes` documents by the admin/server layer before publishing to `/publishedResults`.
5. **Verified Admin RBAC**: Administrative mutations require Firebase Auth with `email_verified == true` and presence in `/admins/{uid}` or the bootstrapped organizer email (`eujotapelima@gmail.com`).
6. **Public Registration & Pre-Registration Privacy**: `/registrations` and `/preRegistrations` are strictly write-only for public visitors (`create` allowed only when `registrationOpen` or `preRegistrationOpen == true` respectively, with forced initial status and strict schema limits) and readable/updatable/deletable exclusively by verified admins.
7. **Live Announcements Likes & Chat Moderation**: `/liveAnnouncements` likes can only increment by `+1` atomically paired with a unique `/liveAnnouncementLikes/{announcementId}_{visitorId}` receipt (`existsAfter` + `getAfter`), preventing duplicate inflation. `/liveChatMessages` cannot spoof `isAdminBadge: true` and are blocked whenever `liveChatEnabled == false` or `liveChatLocked == true`.

## 2. Adversarial Test Matrix ("Dirty Dozen")
1. Unauthenticated visitor attempts `list` on `/votes` -> `PERMISSION_DENIED`.
2. Unauthenticated visitor attempts `get` on `/publishedResults/a` when `published == false` -> `PERMISSION_DENIED`.
3. Visitor attempts `list` on `/voterReceipts` to enumerate voters -> `PERMISSION_DENIED`.
4. Visitor attempts to submit a duplicate vote on `/votes/a_voter123` when `allowVoteChange == false` -> `PERMISSION_DENIED`.
5. Visitor attempts to vote in a group where `votingStatus == 'closed'` -> `PERMISSION_DENIED`.
6. Visitor attempts to vote for a participant belonging to Group B inside Group A's vote -> `PERMISSION_DENIED`.
7. Visitor attempts to spoof `createdAt` timestamp in the past/future -> `PERMISSION_DENIED`.
8. Visitor attempts to create `/votes/a_voter123` without atomic `/voterReceipts/a_voter123` -> `PERMISSION_DENIED`.
9. Visitor attempts to inject a shadow field (`isAdmin: true`) into `/votes` or `/participants` -> `PERMISSION_DENIED`.
10. Unverified email token matching admin email attempts to write `/groups/a` -> `PERMISSION_DENIED`.
11. Non-admin authenticated user attempts to grant themselves admin in `/admins/{uid}` -> `PERMISSION_DENIED`.
12. Oversized 10KB ID injected into `/participants/{id}` -> `PERMISSION_DENIED`.
13. Visitor attempts `list` on `/preRegistrations` or `create` on `/preRegistrations` when `preRegistrationOpen == false` or with `status: 'prioritized'` -> `PERMISSION_DENIED`.
14. Visitor attempts to directly overwrite `/liveAnnouncements/{id}` `likesCount` to `9999` without an atomic `/liveAnnouncementLikes` receipt -> `PERMISSION_DENIED`.
15. Visitor attempts to post in `/liveChatMessages` when `liveChatLocked == true` or with `isAdminBadge: true` -> `PERMISSION_DENIED`.

