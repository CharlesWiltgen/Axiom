
# Siri for Notes, Lists, and Reminders Apps

Moving a note-taking, to-do, or list app's Siri support into the 27 cycle. The 27 SDK deprecates SiriKit's Lists and Notes intents with one instruction — "Please adopt the Notes or Reminders AppSchema domain instead" — and that replacement does not cover every platform or every intent the old domain had.

| Path | Reached by | Platforms |
|---|---|---|
| `.notes.*` / `.reminders.*` App Intents schemas | Siri AI (Apple Intelligence) | `OS27`, not watchOS/tvOS |
| SiriKit Lists and Notes (`INAddTasksIntent`, `INCreateNoteIntent`, …), deprecated | Classic Siri | iOS, watchOS, visionOS; not macOS/tvOS |
| App Shortcuts (`AppShortcutsProvider`), not deprecated | The fixed phrases you define, in any Siri | iOS, watchOS, visionOS; not supported in macOS or tvOS per Apple's Human Interface Guidelines, though the API is annotated for both |

Every required parameter, property, case, and return type for both domains: `skills/app-schemas-ref.md`. Phrases and the separate App Shortcuts Siri opt-in: `skills/app-shortcuts-ref.md`. The Siri AI vs classic Siri split, worked through for audio: `skills/siri-audio.md`.

## When to Use This Skill

- An app handles `INAddTasksIntent`, `INSetTaskAttributeIntent`, `INSnoozeTasksIntent`, `INCreateNoteIntent`, `INSearchForNotebookItemsIntent`, `INAppendToNoteIntent`, `INCreateTaskListIntent`, or `INDeleteTasksIntent`, and the 27 SDK now warns
- Adding "create a reminder", "mark this as done", or "add to my note" Siri support to a notes, list, or task app
- Adopting any `@AppIntent(schema: .reminders.…)` or `.notes.…` schema
- Deciding what to do about watchOS, or about users on iOS 26

NOT for EventKit access to the system Reminders store (`skills/eventkit.md`), or App Intents mechanics in general (`skills/app-intents-ref.md`).

## What the SDK Says

In the iOS 27.3 SDK headers:

| SiriKit class | State | Message |
|---|---|---|
| `INAddTasksIntent`, `INSetTaskAttributeIntent`, `INSnoozeTasksIntent`, `INCreateNoteIntent`, `INSearchForNotebookItemsIntent` (and their handling, response, and value types such as `INTaskPriority`) | Deprecated in iOS, watchOS, and visionOS 27 | "Please adopt the Notes or Reminders AppSchema domain instead." |
| `INAppendToNoteIntent`, `INCreateTaskListIntent`, `INDeleteTasksIntent` | Deprecated since iOS 15 and watchOS 8, still present | "There is no replacement." |
| All of them | `API_UNAVAILABLE(macos, tvos)` | — |

Deprecated means compile warnings, not removal. The SDK does not say whether classic Siri still dispatches these intents on 27, or still dispatches the three deprecated since 15. Confirm it on a device before you rely on it either way.

## Red Flags

| Thought | Reality |
|---|---|
| "Deprecated, so delete the Intents extension" | It serves users on iOS 26, and classic Siri and Apple Watch wherever SiriKit dispatch still works (no Notes or Reminders schema exists on watchOS). App Shortcuts can cover some of the same requests, but only by your fixed phrases. Delete a handler only after something else covers each of those groups: run each of its requests on Siri AI, on classic Siri, and on Apple Watch, and write down the result. An App Shortcut covers a request only when the same request, parameters included, works through it. |
| "Port each SiriKit intent to the schema of the same name" | The domains differ. Reminders has no snooze schema, notes have no search schema, `createReminder` takes one `title`, not a list of titles, `createList` takes no tasks, no schema deletes a list, and `updateNote` has no `content`, so no schema replaces a note's text (`appendText` only adds). Map by capability (table below). |
| "I'll declare only the parameters my app supports" | The schema fixes the set. `createReminder` requires `images`, `tags`, `urls`, `section`, `recurrence`, and more. A missing one fails the build with `Missing required parameter`. Declare every one, then in `perform()` use each value or say it was not applied: throw, or name it in the dialog. Never drop one silently; the user hears success and their tag or image is gone. |
| "I'll add `@Parameter(title:)` to `images`" | A plain `var images: [IntentFile]` builds, because the schema macro adds `@Parameter(supportedContentTypes: [.image])`. Your own `@Parameter` replaces that one, so it must include `supportedContentTypes:` with an image type, or the build fails: `The 'supportedTypeIdentifiers' argument of parameter 'images' must specify at least one UTType subtype of the following supertypes: 'public.image'`. The same goes for `createNote`/`updateNote` `attachments`, where any type conforming to `public.item` works. |
| "macOS has no Siri path for this" | It does on Siri AI: the schemas include macOS 27. SiriKit Lists/Notes is unavailable on macOS, and Apple's Human Interface Guidelines say App Shortcuts aren't supported there, though people can build their own shortcuts from your App Intents in the Shortcuts app. |
| "My list entity is just a name" | `.reminders.list` and `createList` require `type: .reminders.listType`, an enum that must contain at least `standard`. |
| "A plain `EntityQuery` is enough for my section and folder entities" | Every entity an intent takes as a parameter must be resolvable: `IndexedEntity`, a default `EntityStringQuery`, an `IntentValueQuery`, `UniqueAppEntity`, or `TransientAppEntity`. Otherwise the build fails: `AppSchemaIntent 'reminders.createReminder' requires 'TaskSectionEntity' to conform to 'IndexedEntity', 'UniqueAppEntity', 'TransientAppEntity', provide a default 'EntityStringQuery', or provide an 'IntentValueQuery'`. Measured for `.notes.folder`, `.reminders.section`, and `.reminders.locationTrigger`. An entity used only as a property, such as `.notes.account`, builds with a plain `EntityQuery`. |
| "Green build means Siri can act on 'this reminder'" | The build checks that each parameter entity can be resolved, not that your query finds the reminder or note a request names. Try real requests on a device. |

## Mapping SiriKit to Schemas

Apple publishes no mapping, and says "There is no replacement" for the three intents deprecated in iOS 15. These pairs are Axiom's match of each intent's capability and fields to the closest schema. How Siri AI routes a given spoken request to a schema is untested.

| SiriKit | Schema | Fields |
|---|---|---|
| `INAddTasksIntent` | `.reminders.createReminder` | `taskTitles` → `title`, which holds one title; how Siri AI handles a request naming several is untested; `targetTaskList` → `list`; triggers and `priority` as below |
| `INSetTaskAttributeIntent` | `.reminders.updateReminder` | `targetTask` → `target`; `status` → `isCompleted` (`.unknown` → `nil`); `taskTitle` → `title`; triggers and `priority` as below |
| `INSnoozeTasksIntent` | `.reminders.updateReminder` with a new `dueDate` | `tasks` → `target`, which holds one reminder; how Siri AI handles "snooze all of these" is untested. No snooze schema exists |
| `INCreateTaskListIntent` | `.reminders.createList` | `title` → `name`; `type` is new and required. `taskTitles` has no counterpart, so create reminders separately. `groupName` corresponds to the `.reminders.group` entity, which has no create intent |
| `INDeleteTasksIntent` | `.reminders.deleteReminders` (a `DeleteIntent`) | `tasks` → `entities`. `all` and `taskList` ("delete everything in this list") have no counterpart, and no schema deletes the list itself; pass the reminders explicitly |
| `INCreateNoteIntent` | `.notes.createNote` | `title` → `name` (`AttributedString`); `INTextNoteContent.text` → `content`; `INImageNoteContent.image` → `attachments`; `groupName` (a name) → `folder` (your `.notes.folder` entity; look it up by name) |
| `INAppendToNoteIntent` | `.notes.appendText` | `targetNote` → `target`; text content → `content` |
| `INSearchForNotebookItemsIntent` | No search schema in either domain | `.system.searchInApp` (`ShowInAppSearchResultsIntent`) opens your app's own search results; it returns nothing for Siri to read back, as the SiriKit response did |

Field conversions shared by the reminder rows:

| SiriKit | Schema |
|---|---|
| `temporalEventTrigger.dateComponentsRange.startDateComponents` | `dueDate: DateComponents?` |
| `temporalEventTrigger.dateComponentsRange.recurrenceRule` (`INRecurrenceRule`) | `recurrence: Calendar.RecurrenceRule?` |
| `spatialEventTrigger.placemark` (`CLPlacemark`) | `.reminders.locationTrigger` `place: GeoToolbox.PlaceDescriptor` |
| `spatialEventTrigger.event` (`INSpatialEvent` `.arrive`/`.depart`) | `.reminders.locationTriggerEvent` (`arrive`, `depart`) |
| `priority` (`INTaskPriority` `.flagged`/`.notFlagged`/`.unknown`) | `isFlagged: Bool?` — `true`/`false`/`nil` |

Sections (`.reminders.section`, `createSection`) and accounts (`.notes.account`) have no SiriKit counterpart.

## Build Order

1. **Entities first.** Adopt `.reminders.reminder`, `.reminders.list`, `.notes.note`, `.notes.folder`, and every other schema type your intents take or return, with each one's required properties at their exact optionality.
2. **One intent at a time.** Start with the highest-traffic action, usually `createReminder` or `createNote`. Each intent needs every schema type it names already adopted.
3. **Gate for older targets.** Below a 27 deployment target, put `@available(iOS 27.0, macOS 27.0, visionOS 27.0, *)` on every schema type and query. If the target also builds for watchOS or tvOS, at any deployment target, wrap them in `#if !os(watchOS) && !os(tvOS)` too. Without the `#if` the build fails with `'reminders' is unavailable in watchOS`. Adding `@available(watchOS, unavailable) @available(tvOS, unavailable)` instead still fails for Reminders in Swift 6 (`stored property '_type' of 'Sendable'-conforming struct …`). `@available(iOS 27.0, *)` alone also fails on macOS, and `@available(anyAppleOS 27, *)` builds with two warnings per schema property and parameter (`setter cannot be more available than enclosing scope`, Xcode 27.3). Keep the SiriKit handlers for iOS 26 users.
4. **Keep the Intents extension** for classic Siri, and the one your watch app embeds for Apple Watch (whether watchOS 27 Siri still dispatches to it is unverified). Their deprecation warnings are expected and are not a reason to delete the handlers. Add App Shortcuts if you want fixed-phrase requests to work in both Siri AI and classic Siri (not on the Mac or Apple TV). Exception: once the app has any tool intent (`@AppIntent(.tool)`), its App Shortcuts are unavailable to Siri where the Siri AI Developer Preview is active (`skills/siri-ai.md`).
5. **Test each Siri.** Use Siri AI on an Apple Intelligence device, and classic Siri on a device where Siri AI isn't turned on, or one without Apple Intelligence. If you ship a watch app, test Apple Watch separately: Apple lists Siri AI on watchOS 27, so a watch result isn't necessarily classic Siri. Write down what each request did and which Siri answered; that record is what decides when a handler can go. For automated checks of the schema side, use AppIntentsTesting.

## Common Mistakes

| Mistake | Fix |
|---|---|
| `createReminder` returning nothing | `perform()` must return `some IntentResult & ReturnsValue<YourReminderEntity>`; the same holds for `createList`, `createSection`, `updateReminder`, and all three Notes intents |
| Declaring `isPinned` on `createNote` as `Bool?` | Required non-optional on `createNote`, optional on `updateNote`. Check each intent's row |
| Mapping `INTaskPriority.unknown` to `false` | `isFlagged` is optional; unknown is `nil` |
| Deleting reminders by list | `deleteReminders` takes the reminders themselves; resolve the list's reminders first |
| Calling a schema entity's memberwise init | Its parameters are `EntityProperty` wrappers (`'nil' is not compatible with expected argument type 'EntityProperty<Date?>'`). Write an explicit `init` |

## Resources

**WWDC**: 2026-240, 2026-343, 2026-344, 2026-295

**Docs**: /appintents/app-schema-domain-notes, /appintents/app-schema-domain-reminders, /appintents/app-schema-domains

**Skills**: app-schemas-ref, app-shortcuts-ref, siri-audio, siri-audio-ref, app-intents-ref, eventkit
