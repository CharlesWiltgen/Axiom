
# Siri for Video Apps

Making "play X in YourApp", "play the trailer for X", and watch-list requests work: movies, TV shows, episodes, and creator videos. Only Siri AI (27.3, built on Apple Intelligence) is documented to reach a video app's content: Apple lists SiriKit media as audio-only (`INPlayMediaIntent`: "Siri Intents (audio only)").

| Path | Reached by | You build |
|---|---|---|
| App Intents Video schema domain (iOS, iPadOS, tvOS, visionOS 27.3) | Siri AI | schema entities, each findable, + `playContent`/`playTrailer`/`addToWatchList`/`removeFromWatchList` + an `IntentValueQuery` over `VideoSearch` (27.3 SDK; not Mac Catalyst) |
| Now Playing commands | Both Siris, while your app is the current player | `MPRemoteCommandCenter` commands + now-playing metadata |

Exact required properties, parameters, and unions: `skills/app-schemas-ref.md` (Video). Generic App Intents traps (cold-launch dependencies, error types): `skills/app-intents.md`.

## When to Use This Skill

- Adding Siri playback, trailers, or a watch list to a video, streaming, or TV app
- Adopting `@AppEntity(schema: .video.movie)` or any `.video.*` schema, or Apple's `VideoSearch`
- A SiriEvaluations run says `playContent` wasn't called, or reports no reply
- Shipping one code base to iOS, tvOS, and macOS with video intents in it

NOT for audio apps (`skills/siri-audio.md`), the player and Now Playing session (axiom-media (skills/now-playing.md)), or custom `.tool` actions (`skills/siri-ai.md`).

## Red Flags

| Thought | Reality |
|---|---|
| "The `VideoSearch` query doesn't compile, so skip it" | It compiles with the 27.3 SDK on iOS, tvOS, and visionOS (step 4), but not for Mac Catalyst (`does not conform to protocol 'IntentValueQuery'`). On iPadOS 27.3, `playContent` ran for every title request ("play X in YourApp", "watch X in YourApp", and "play X") with the query; without it, title requests also played in earlier testing (not re-measured on 27.3). With it, Siri calls the query for app-named title requests, and it's the only thing "play something in YourApp" reaches (step 4). |
| "`.unspecified` handles 'play something', so an empty search result is fine" | "Play something in YourApp" never arrived as `.unspecified` (2 requests, iPadOS 27.3): Siri sent `.searchQuery("YourApp")` and then `.searchQuery("something")`; with the fallback only `.searchQuery("something")` arrived. With an empty result `playContent` didn't run, and Siri offered ten titles the app doesn't have ("Something's Gotta Give", "There's Something About Mary", …). Fall back to your `.unspecified` list when the text matches nothing, knowing its risk (step 4). |
| "Xcode will warn me if the playback group is incomplete" | No warning: a `playContent`-only build reports 0 warnings on Xcode 27.3, though Apple's DocC says it warns. Add the query without waiting for a warning. |
| "SiriEvaluations says `playContent` wasn't called, so playback is broken" | Measured on iPadOS 27.3: SiriEvaluations scored every play request that completed "not called" (10 of 10; the 11th was cut short) and reported no reply for title plays, including the 8 whose `perform()` ran by the app's own record (the rest were "play something" turns and an unknown title, in none of which `perform()` ran). Trailer and watch-list intents were reported called, with Siri's success reply. Judge `playContent` by what your app recorded. |
| "Add a SiriKit `INPlayMediaIntent` handler as the classic-Siri fallback, like audio" | Apple's `INPlayMediaIntent` page says "Siri Intents (audio only)", so don't build a SiriKit video fallback. Untested: the SDK still has `INMediaCategoryVideo` and the older `PlayVideoIntent` system intent. |
| "`IndexedEntity` makes the movies findable everywhere" | The tvOS SDK has no `IndexedEntity` and no `indexAppEntities`, so the entity's `EntityStringQuery` and the `VideoSearch` query are what's left there (untested on a tvOS device). |
| "Gate the types `@available(macOS, unavailable)` and share the file with the Mac target" | The Video domain is unavailable in native macOS (`'video' is unavailable in macOS`), and with that gate the macro still fails the macOS build in Swift 6 (`stored property '_content' of 'Sendable'-conforming struct '…' has non-Sendable type 'IntentParameter<…>'`). Keep the file out of native macOS and watchOS with `#if`, although Apple's release notes list macOS (189805051). Mac Catalyst compiles the entities and intents but not the `VideoSearch` query (`#if !targetEnvironment(macCatalyst)`); whether Siri AI on a Mac reaches a Catalyst app's Video intents is untested. |
| "Add `.tool` so Siri can call it" | `.tool` is a build error on every Video intent; the schema already reaches Siri. |
| "I'll ask for confirmation before removing from the watch list" | The system already asks "Remove this from your watch list?" (SiriEvaluations shows "From YourApp: …"), and the intent ran after "Yes". |

## Build Order

### 1. Now Playing commands (both Siris)
"Pause" and "skip ahead" go through `MPRemoteCommandCenter` and now-playing metadata, not App Intents. axiom-media (skills/now-playing.md).

### 2. Schema entities, each findable
Adopt only the entity schemas you can play or list: `movie`, `tvShow`, `tvSeason`, `tvEpisode`, `freeformVideo`. Their required properties pull in `.video.person` and `.video.image` entities (and the `imageType`/`personRole` enums), plus `.video.contentCreator` and `videoContentType` for `freeformVideo`, even if you fill them with empty arrays. Schema properties take no default values (`var genres: [String] = []` fails `extra argument 'wrappedValue' in call`); assign them in an `init`.

Every entity Siri can pass you needs a way to be found:
- `defaultQuery` that is an **`EntityStringQuery`**, on every platform. On tvOS nothing else can find titles (device behavior untested).
- `IndexedEntity` + `indexAppEntities` for a local, bounded catalog on iOS, iPadOS, and visionOS; add the conformance in an extension outside tvOS.

### 3. Unions and intents
Each intent takes a `@UnionValue` enum: `VideoContent` for `playContent`, `TrailerContent` for `playTrailer`, `WatchListContent` for the watch list. Keep only the cases you support; one case builds. Adopt only the intents your app really performs.

```swift
import AppIntents
#if !os(macOS) && !os(watchOS)

@available(iOS 27.3, tvOS 27.3, visionOS 27.3, *)
@AppEntity(schema: .video.movie)
struct MovieEntity: AppEntity {
    static let defaultQuery = MovieQuery()
    let id: String
    var castAndCrew: [PersonEntity]
    var description: String?
    var duration: Duration?
    var genres: [String]
    var images: [ImageEntity]
    var releaseDate: Date?
    var title: String
    var trailers: [URL]
    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(title)") }

    init(id: String, title: String) {
        self.id = id
        castAndCrew = []; description = nil; duration = nil; genres = []
        images = []; releaseDate = nil; self.title = title; trailers = []
    }
}

#if !os(tvOS)
@available(iOS 27.3, visionOS 27.3, *)
extension MovieEntity: IndexedEntity {}
#endif

@available(iOS 27.3, tvOS 27.3, visionOS 27.3, *)
struct MovieQuery: EntityStringQuery {
    func entities(for identifiers: [String]) async throws -> [MovieEntity] {
        Catalog.movies(ids: identifiers)
    }
    func entities(matching string: String) async throws -> [MovieEntity] {
        Catalog.search(string)
    }
}

@available(iOS 27.3, tvOS 27.3, visionOS 27.3, *)
@AppEntity(schema: .video.person)
struct PersonEntity: AppEntity {
    static let defaultQuery = PersonQuery()
    let id: String
    var characterNames: [String]
    var description: String?
    var image: ImageEntity?
    var name: String
    var roles: [PersonRole]
    var url: URL?
    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}

@available(iOS 27.3, tvOS 27.3, visionOS 27.3, *)
struct PersonQuery: EntityQuery {
    func entities(for identifiers: [String]) async throws -> [PersonEntity] { [] }
}

@available(iOS 27.3, tvOS 27.3, visionOS 27.3, *)
@AppEntity(schema: .video.image)
struct ImageEntity: AppEntity {
    static let defaultQuery = ImageQuery()
    let id: String
    var height: Int?
    var type: ImageKind
    var url: URL
    var width: Int?
    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "Artwork") }
}

@available(iOS 27.3, tvOS 27.3, visionOS 27.3, *)
struct ImageQuery: EntityQuery {
    func entities(for identifiers: [String]) async throws -> [ImageEntity] { [] }
}

@available(iOS 27.3, tvOS 27.3, visionOS 27.3, *)
@AppEnum(schema: .video.imageType)
enum ImageKind: String, AppEnum {
    case headshot, hero, logo, standardPoster, widePoster
    static let caseDisplayRepresentations: [ImageKind: DisplayRepresentation] = [
        .headshot: "Headshot", .hero: "Hero", .logo: "Logo", .standardPoster: "Poster", .widePoster: "Wide Poster",
    ]
}

@available(iOS 27.3, tvOS 27.3, visionOS 27.3, *)
@AppEnum(schema: .video.personRole)
enum PersonRole: String, AppEnum {
    case actor, creator, director, executiveProducer, other, producer, writer
    static let caseDisplayRepresentations: [PersonRole: DisplayRepresentation] = [
        .actor: "Actor", .creator: "Creator", .director: "Director", .executiveProducer: "Executive Producer",
        .other: "Other", .producer: "Producer", .writer: "Writer",
    ]
}

@available(iOS 27.3, tvOS 27.3, visionOS 27.3, *)
@UnionValue
enum PlayableVideo {
    case movie(MovieEntity)
}

@available(iOS 27.3, tvOS 27.3, visionOS 27.3, *)
@AppIntent(schema: .video.playContent)
struct PlayTitleIntent: AppIntent {
    var content: PlayableVideo

    func perform() async throws -> some IntentResult {
        switch content {
        case .movie(let movie): await Player.shared.play(movieID: movie.id)
        }
        return .result()
    }
}
#endif
```

`Catalog` and `Player` stand for your own catalog search and playback service; they must work from a Siri launch with no window (`skills/app-intents.md`). `PersonQuery` and `ImageQuery` return nothing only because this sample leaves `castAndCrew` and `images` empty; once you fill them, resolve those IDs from your catalog. Deployment target below 27.3: the `@available` lines are required. Intents in a shared Swift package need an `AppIntentsPackage` in the package and one in each app target that lists it in `includedPackages` (`skills/app-intents-ref.md`, AppIntentsPackage).

Replies on an iPad (iPadOS 27.3): `playTrailer` "Done."; `addToWatchList` "I've added *X* to your watchlist in *YourApp*."; `removeFromWatchList` the system's confirmation, then "I've removed *X* from your watchlist in *YourApp*." `playContent`: SiriEvaluations reported no reply for title plays; nobody listened on the device.

Default policies: Video intents `.requiresAuthentication` except `addToWatchList` (`.alwaysAllowed`); entities `.alwaysAllowed` except `freeformVideo` (`skills/app-schemas-ref.md`, Video).

### 4. The `VideoSearch` query (27.3)
Apple's playback "use-case group" is `playContent` plus an `IntentValueQuery` over `VideoSearch`. The query compiles with the 27.3 SDK on iOS, tvOS, and visionOS. Mac Catalyst rejects it (`does not conform to protocol 'IntentValueQuery'`), so gate it out there. Return the `playContent` union (`PlayableVideo` in step 3). Nothing registers the query, yet Siri called it on an iPad (below); that it's matched by input and result type is inferred from Apple's audio pattern. Handle all three criteria, and when the search text matches nothing, return the same list as `.unspecified` rather than nothing (below).

```swift
import AppIntents
import MediaIntents
#if !os(macOS) && !os(watchOS) && !targetEnvironment(macCatalyst)

@available(iOS 27.3, tvOS 27.3, visionOS 27.3, *)
struct VideoSearchQuery: IntentValueQuery {
    func values(for input: VideoSearch) async throws -> [PlayableVideo] {
        let movies: [MovieEntity]
        switch input.criteria {
        case .searchQuery(let text):
            let found = Catalog.search(text)
            movies = found.isEmpty ? Catalog.continueWatching() : found
        case .unspecified: movies = Catalog.continueWatching()
        case .urls(let urls): movies = Catalog.movies(for: urls)
        @unknown default: movies = []
        }
        return movies.map { .movie($0) }
    }
}
#endif
```

The query adds to step 2's findability rather than replacing it. Keep the `EntityStringQuery` and the index: an app-less "play X" didn't call the query (below), and the trailer and watch-list intents take entities, not the query's result.

Measured on one iPad on iPadOS 27.3, with the query (n = 1–3 per request):
- Title requests naming the app ("play X in YourApp", "watch X in YourApp") called the query with the bare title (`.searchQuery("The Copper Lantern")`, 1 to 3 calls per request), then `playContent`. An app-less "play X" didn't call it (2 of 2). `playContent` ran for every title request (8 of 8).
- "Play something in YourApp" never arrived as `.unspecified` (2 requests): Siri sent `.searchQuery("YourApp")`, then `.searchQuery("something")`; with the fallback only one of the two arrived. With an empty result `playContent` didn't run: Siri asked "What would you like to play in YourApp?" and listed ten titles that aren't in the app. With the fallback above, Siri asked the same question and listed the app's titles.
- With the fallback, a title not in the catalog didn't run `playContent`: Siri said it couldn't find it and offered the available titles (1 of 1).
- The fallback's risk: it hands Siri unrelated titles for any text that matches nothing, including the app's own name, so a misheard or unknown title could play the wrong video. It was safe in the one unknown-title request, with a 3-title catalog returned as the fallback; a large catalog or a `continueWatching()` list is untested.

### 5. Context
Annotate on-screen titles with `appEntityIdentifier` so Siri can resolve "this" to the title on screen (`skills/siri-ai.md`, "Context Siri also uses").

## Testing Ladder

1. **Build**: metadata phase clean on every platform you ship (iOS and tvOS export separately; check both `Metadata.appintents/extract.actionsdata`).
2. **Shortcuts app**: run each intent by hand.
3. **Siri on a device**: "play X in YourApp", "watch X in YourApp", "play X" without the app name, "play something in YourApp", a title you don't carry, the trailer, and add and remove. With SiriEvaluations, have `perform()` record what it played and check that record: the eval scores `playContent` as not called even when it ran. Check that the video actually appears on screen, not only that `perform()` ran: the measured probe only recorded the request, from an app already running in the background.

## Common Mistakes

| Mistake | Cost | Fix |
|---|---|---|
| `VideoSearch` query that returns `[]` when the text matches nothing | `playContent` doesn't run for "Play something in YourApp": Siri offered titles the app doesn't have (iPadOS 27.3, 1 request) | Return the `.unspecified` list instead, and test an unknown title (step 4) |
| Treating the `VideoSearch` query as a replacement for step 2 | App-less "play X" didn't reach the query; trailer and watch-list intents still need findable entities; tvOS has no index (untested on a tvOS device) | Keep step 2; the query is additive |
| `VideoSearch` query in the Mac Catalyst build | `does not conform to protocol 'IntentValueQuery'` | `#if !targetEnvironment(macCatalyst)` around the query |
| Plain `EntityQuery` as the default query | Siri can't look titles up by name, and on tvOS no index exists to fall back on | `EntityStringQuery` |
| `IndexedEntity` on the shared type | tvOS build fails `cannot find type 'IndexedEntity' in scope` | Conformance in a `#if !os(tvOS)` extension |
| Video file in the macOS target | Build fails, even with `@available(macOS, unavailable)` | `#if !os(macOS) && !os(watchOS)` |
| Own confirmation before removing from the watch list | People confirm twice | Rely on the system's prompt |
| Reading SiriEvaluations' `Calls` for `playContent` | A working feature looks broken | The app's own record |

## Resources

**Docs**: /appintents/app-schema-domain-video, /mediaintents/videosearch, /intents/inplaymediaintent

**Skills**: skills/app-schemas-ref.md, skills/siri-ai.md, skills/siri-audio.md, skills/app-intents.md, skills/siri-evaluations-ref.md, axiom-media (skills/now-playing.md)
