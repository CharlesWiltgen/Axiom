
# MapKit Patterns

MapKit patterns and anti-patterns for iOS apps. Prevents common mistakes: using MKMapView when SwiftUI Map suffices, annotations in view bodies, unguarded setRegion calls, and performance issues with large annotation counts.

## When to Use

- Adding a map to your iOS app
- Displaying annotations, markers, or custom pins
- Implementing search (address, POI, autocomplete)
- Adding directions/routing to a map
- Debugging map display issues (annotations not showing, region jumping)
- Optimizing map performance with many annotations
- Deciding between SwiftUI Map and MKMapView

## Related Skills

- `axiom-location (skills/mapkit-ref.md)` — Complete API reference
- `axiom-location (skills/mapkit-diag.md)` — Symptom-based troubleshooting
- `axiom-location (skills/core-location.md)` — Location authorization and monitoring

---

## Part 1: Anti-Patterns

| Anti-Pattern | Consequence | Fix |
|---|---|---|
| Using MKMapView when SwiftUI Map suffices | UIViewRepresentable boilerplate to write and maintain | Use SwiftUI `Map {}` for standard map features |
| Creating annotations in SwiftUI view body | Annotations are recreated on every update, so large sets freeze the UI | Move annotations to model, use `@State` or `@Observable` |
| No annotation view reuse (MKMapView) | One view per annotation: memory spikes and scroll lag as the count grows | `dequeueReusableAnnotationView(withIdentifier:for:)` |
| `setRegion` in `updateUIView` without guard | Any unrelated state change snaps the map back over the user's pan | Compare with the last region you applied or the delegate reported, not `mapView.region` (`mapkit-ref.md`) |
| Ignoring MapCameraPosition (SwiftUI) | Can't programmatically control camera, broken "center on user" | Bind `position` parameter to `@State var cameraPosition` |
| Geocoding with `CLGeocoder` | Deprecation warnings from iOS 26 ("Use MapKit") | Use `MKGeocodingRequest(addressString:)` and `try await request.mapItems` |
| Not filtering annotations to visible region | Every annotation loads at once, however few are on screen | Fetch by visible region and add only those (`mapView.annotations(in:)` only searches annotations already added) |
| Ignoring `resultTypes` in MKLocalSearch | Irrelevant results, slow search | Set `.resultTypes = [.pointOfInterest]` or `.address` to filter |

---

## Part 2: Decision Trees

### Decision Tree 1: SwiftUI Map vs MKMapView

```dot
digraph {
    "Need map in app?" [shape=diamond];
    "Need custom tile overlay?" [shape=diamond];
    "Need fine-grained delegate control?" [shape=diamond];
    "Need clustering?" [shape=diamond];
    "Use SwiftUI Map" [shape=box];
    "Use MKMapView\nvia UIViewRepresentable" [shape=box];

    "Need map in app?" -> "Need custom tile overlay?" [label="yes"];
    "Need custom tile overlay?" -> "Use MKMapView\nvia UIViewRepresentable" [label="yes"];
    "Need custom tile overlay?" -> "Need fine-grained delegate control?" [label="no"];
    "Need fine-grained delegate control?" -> "Use MKMapView\nvia UIViewRepresentable" [label="yes"];
    "Need fine-grained delegate control?" -> "Need clustering?" [label="no"];
    "Need clustering?" -> "Use MKMapView\nvia UIViewRepresentable" [label="yes"];
    "Need clustering?" -> "Use SwiftUI Map" [label="no"];
}
```

#### When SwiftUI Map is Right (most apps)

- Standard map with markers and annotations
- Programmatic camera control
- Built-in user location display
- Shape overlays (circle, polygon, polyline)
- Map style selection (standard, imagery, hybrid)
- Selection handling

#### When MKMapView is Required

- Custom tile overlays (e.g., OpenStreetMap, custom imagery)
- Fine-grained delegate control (`mapViewWillStartLoadingMap(_:)`, `mapViewDidFinishLoadingMap(_:)`)
- Custom annotation view animations beyond SwiftUI
- Annotation clustering (`clusteringIdentifier` on `MKAnnotationView`)
- Advanced overlay rendering with custom MKOverlayRenderer subclasses

### Decision Tree 2: Annotation Strategy by Count

```
Annotation count? (rules of thumb, not MapKit limits: measure scrolling on a device)
├─ < 100 → Marker/Annotation directly in a Map {} content builder
│
├─ 100-500 → Map {} if scrolling stays smooth on a device, else MKMapView with view reuse
│   Move to MKMapView clustering sooner if markers overlap
│
├─ 500-1000 → Add clustering (MKMapView only)
│   Set .clusteringIdentifier on annotation views
│   MKMapView: view.clusteringIdentifier = "poi"
│
├─ > 1000 → Also filter to the visible region
│   Fetch only annotations within mapView.region
│
└─ 5000+ → Also pre-cluster on the server
    Send cluster centroids, not raw points
```

#### Visible-Region Filtering (SwiftUI)

Only load annotations within the visible map region. Prevents loading all 10K+ annotations at once:

```swift
struct MapView: View {
    @State private var cameraPosition: MapCameraPosition
    @State private var visibleAnnotations: [Location] = []

    let allLocations: [Location]  // Full dataset

    // Start on a region that contains data. With no content yet, `.automatic` opens on
    // a default region, and data outside it never loads
    init(allLocations: [Location], startingRegion: MKCoordinateRegion) {
        self.allLocations = allLocations
        _cameraPosition = State(initialValue: .region(startingRegion))
    }

    var body: some View {
        Map(position: $cameraPosition) {
            ForEach(visibleAnnotations) { location in
                Marker(location.name, coordinate: location.coordinate)
            }
        }
        .onMapCameraChange(frequency: .onEnd) { context in
            visibleAnnotations = allLocations.filter { location in
                context.region.contains(location.coordinate)
            }
        }
    }
}

extension MKCoordinateRegion {
    func contains(_ coordinate: CLLocationCoordinate2D) -> Bool {
        let latDistance = abs(coordinate.latitude - center.latitude)
        // Wrap at ±180° so a region crossing the antimeridian still matches
        let lngDistance = abs((coordinate.longitude - center.longitude).remainder(dividingBy: 360))
        return latDistance <= span.latitudeDelta / 2 && lngDistance <= span.longitudeDelta / 2
    }
}
```

#### Why Clustering Matters

Without clustering, on a dense map:
- Map is unreadable (pins overlap completely)
- Scroll/zoom lag increases with every annotation
- Memory grows linearly with annotation count

With clustering:
- User sees meaningful groups with counts
- Only visible cluster markers rendered
- Tap to expand reveals individual annotations

### Decision Tree 3: Search and Directions

```
Search implementation:
├─ User types search query
│   └─ MKLocalSearchCompleter (real-time autocomplete)
│       Configure: resultTypes, region bias
│       └─ User selects result
│           └─ MKLocalSearch (full result with MKMapItem)
│               Pass the completion to MKLocalSearch.Request(completion:)
│
└─ Programmatic search (e.g., "nearest gas station")
    └─ MKLocalSearch with naturalLanguageQuery
        Configure: resultTypes, region, pointOfInterestFilter

Directions implementation:
├─ MKDirections.Request
│   Set source (MKMapItem.forCurrentLocation()) and destination
│   Set transportType (.automobile, .walking, .cycling; .transit is ETA-only)
│
└─ MKDirections.calculate()
    └─ MKRoute
        ├─ .polyline → Display as MapPolyline or MKPolylineRenderer
        ├─ .expectedTravelTime → Show ETA
        ├─ .distance → Show distance
        └─ .steps → Turn-by-turn instructions
```

---

## Part 3: Pressure Scenarios

### Scenario 1: "Just Wrap MKMapView in UIViewRepresentable"

**Setup**: Adding a map to a SwiftUI app. Developer is familiar with MKMapView from UIKit projects.

**Pressure**: "I know MKMapView well. SwiftUI Map is new and might be limited."

**Expected with skill**: Check the decision tree. If the app needs standard markers, annotations, camera control, user location, and shape overlays — SwiftUI Map handles all of that. Use it.

**Anti-pattern without skill**: A UIViewRepresentable + Coordinator wrapping MKMapView, manually bridging state, implementing delegate methods for annotation views, fighting updateUIView region resets — when a short `Map {}` with content builder would have worked.

**Cost**: Unnecessary boilerplate + ongoing maintenance burden.

**The test**: Can you list a specific feature the app needs that SwiftUI Map cannot provide? If not, use SwiftUI Map.

**Variant: the wrapper is half-built and the deadline is tomorrow.** That is still the moment to switch, and it saves time. Finishing the wrapper means writing the region-sync guard, the Coordinator, selection bridging and annotation diffing, each a bug source listed in Part 1. The same screen in `Map` is markers from `ForEach` over the model, `Map(position:selection:)` with a `MapCameraPosition` for Recenter, and `UserAnnotation()` for the blue dot, with none of those bugs. "It's already started" and "we're out of time" are reasons to switch, not to stay. Keep the wrapper only when you can name the MKMapView-only feature the screen needs, and say which one.

### Scenario 2: "Add All 10,000 Pins to the Map"

**Setup**: App has a database of 10,000 location data points. Product manager wants users to see all locations on the map.

**Pressure**: "Users need to see ALL locations. Just add them all."

**Expected with skill**: Use clustering + visible region filtering. 10K annotations without clustering is unusable — pins overlap, scrolling lags, memory spikes. Clustering shows meaningful groups. Visible region filtering loads only what's on screen.

**Anti-pattern without skill**: Adding all 10,000 annotations at once. Map becomes an unreadable blob of overlapping pins. Scroll lag makes the app feel broken, and memory grows with every annotation.

**Implementation path**:
1. Enable clustering (`.clusteringIdentifier`)
2. Fetch annotations only within visible region (`.onMapCameraChange` + query)
3. Server-side pre-clustering for datasets of 5,000+ if possible

### Scenario 3: "Search Isn't Finding Results"

**Setup**: MKLocalSearch returns irrelevant or empty results. Developer considers adding Google Maps SDK.

**Pressure**: "MapKit search is broken. Let me add a third-party SDK."

**Expected with skill**: Check configuration first. MapKit search needs:
1. `resultTypes` — filter to `.pointOfInterest` or `.address` (default returns everything)
2. `region` — bias results to the visible map region
3. Query format — natural language like "coffee shops" works; structured queries don't

**Anti-pattern without skill**: Adding Google Maps SDK (larger binary, API key management, billing setup) when MapKit search works correctly with proper configuration.

**Cost**: A third-party dependency to add and maintain, when setting `resultTypes` and `region` would have fixed the search.

---

## Part 4: Core Location Integration

MapKit and Core Location interact in ways that surprise developers.

### MapKit Doesn't Ask for Permission

`showsUserLocation`, a user tracking mode, `UserAnnotation()`, `MapUserLocationButton()` and a `.userLocation` camera never show the location prompt. Your app has to ask.

This means:
- If nothing has requested authorization, there is no prompt and no blue dot
- If denied, the blue dot silently doesn't appear either
- MKMapView reports both cases to `mapView(_:didFailToLocateUserWithError:)`; SwiftUI `Map` reports nothing

#### Recommended Pattern

Request authorization explicitly BEFORE showing the map:

```swift
// 1. Request authorization with context
let session = CLServiceSession(authorization: .whenInUse)

// 2. Then show map with user location
Map {
    UserAnnotation()
}
```

### CLServiceSession

For continuous location display on a map, create a `CLServiceSession`:

```swift
@Observable
class MapModel {
    var cameraPosition: MapCameraPosition = .automatic
    private var locationSession: CLServiceSession?

    func startShowingUserLocation() {
        locationSession = CLServiceSession(authorization: .whenInUse)
    }

    func stopShowingUserLocation() {
        locationSession = nil
    }
}
```

### Cross-Reference

For full authorization decision trees, monitoring patterns, and background location:
- `axiom-location (skills/core-location.md)` — Authorization strategy, monitoring approach
- `axiom-location (skills/core-location-diag.md)` — "Location not working" troubleshooting
- `axiom-performance (skills/energy.md)` — Location as battery subsystem

---

## Part 5: SwiftUI Map Quick Start

The most common pattern — a map with markers and user location:

```swift
struct ContentView: View {
    @State private var cameraPosition: MapCameraPosition = .automatic
    @State private var selectedID: Location.ID?

    let locations: [Location]  // Your model

    var body: some View {
        Map(position: $cameraPosition, selection: $selectedID) {
            UserAnnotation()

            ForEach(locations) { location in
                Marker(location.name, coordinate: location.coordinate)
                    .tint(location.category.color)
                    .tag(location.id)  // selection receives this tag
            }
        }
        .mapStyle(.standard(elevation: .realistic))
        .mapControls {
            MapUserLocationButton()
            MapCompass()
            MapScaleView()
        }
        .onChange(of: selectedID) { _, id in
            if let id {
                handleSelection(id)
            }
        }
    }
}
```

#### Key Points

- `@State var cameraPosition` — bind for programmatic camera control
- `selection: $selectedID` — receives the tag of the tapped marker; the binding's type must match the tag's type (an `MKMapItem?` binding never matches a marker tagged with your model's ID)
- `MapCameraPosition.automatic` — system manages initial view
- `.mapControls {}` — built-in UI for location button, compass, scale
- `ForEach` in content builder — dynamic annotations from data

---

## Part 6: Search Implementation Pattern

Complete search with autocomplete:

```swift
@Observable
class SearchModel {
    var searchText = ""
    var completions: [MKLocalSearchCompletion] = []
    var searchResults: [MKMapItem] = []

    private let completer = MKLocalSearchCompleter()
    private var completerDelegate: CompleterDelegate?

    init() {
        completerDelegate = CompleterDelegate { [weak self] results in
            self?.completions = results
        }
        completer.delegate = completerDelegate
        completer.resultTypes = [.pointOfInterest, .address]
    }

    func updateSearch(_ text: String) {
        searchText = text
        completer.queryFragment = text
    }

    func search(for completion: MKLocalSearchCompletion) async throws {
        let request = MKLocalSearch.Request(completion: completion)
        request.resultTypes = [.pointOfInterest, .address]
        let search = MKLocalSearch(request: request)
        let response = try await search.start()
        searchResults = response.mapItems
    }

    func search(query: String, in region: MKCoordinateRegion) async throws {
        let request = MKLocalSearch.Request()
        request.naturalLanguageQuery = query
        request.region = region
        request.resultTypes = .pointOfInterest
        let search = MKLocalSearch(request: request)
        let response = try await search.start()
        searchResults = response.mapItems
    }
}
```

#### MKLocalSearchCompleter Delegate (Required)

```swift
class CompleterDelegate: NSObject, MKLocalSearchCompleterDelegate {
    let onUpdate: ([MKLocalSearchCompletion]) -> Void

    init(onUpdate: @escaping ([MKLocalSearchCompletion]) -> Void) {
        self.onUpdate = onUpdate
    }

    func completerDidUpdateResults(_ completer: MKLocalSearchCompleter) {
        onUpdate(completer.results)
    }

    func completer(_ completer: MKLocalSearchCompleter, didFailWithError error: Error) {
        // Handle error — network issues, rate limiting
    }
}
```

#### Rate Limiting

Apple rate-limits MapKit search. For autocomplete:
- `MKLocalSearchCompleter` handles its own throttling internally
- Don't create a new completer per keystroke — reuse one instance
- Set `queryFragment` on each keystroke; the completer debounces

For `MKLocalSearch`:
- Don't fire a search on every keystroke — use the completer for autocomplete
- Fire `MKLocalSearch` only when the user selects a completion or submits

---

## Part 7: Directions Implementation Pattern

```swift
func calculateDirections(
    from source: CLLocationCoordinate2D,
    to destination: MKMapItem,
    transportType: MKDirectionsTransportType = .automobile
) async throws -> MKRoute {
    let request = MKDirections.Request()
    request.source = MKMapItem(
        location: CLLocation(latitude: source.latitude, longitude: source.longitude),
        address: nil
    )
    request.destination = destination
    request.transportType = transportType

    let directions = MKDirections(request: request)
    let response = try await directions.calculate()

    guard let route = response.routes.first else {
        throw MapError.noRouteFound
    }
    return route
}
```

#### Displaying the Route (SwiftUI)

```swift
Map(position: $cameraPosition) {
    if let route {
        MapPolyline(route.polyline)
            .stroke(.blue, lineWidth: 5)
    }

    Marker("Start", coordinate: startCoord)
    Marker("End", coordinate: endCoord)
}
```

#### Displaying the Route (MKMapView)

```swift
// Add overlay
mapView.addOverlay(route.polyline, level: .aboveRoads)

// Implement renderer delegate
func mapView(_ mapView: MKMapView, rendererFor overlay: MKOverlay) -> MKOverlayRenderer {
    if let polyline = overlay as? MKPolyline {
        let renderer = MKPolylineRenderer(polyline: polyline)
        renderer.strokeColor = .systemBlue
        renderer.lineWidth = 5
        return renderer
    }
    return MKOverlayRenderer(overlay: overlay)
}
```

#### Route Information

```swift
let route: MKRoute = ...
let travelTime = route.expectedTravelTime  // TimeInterval in seconds
let distance = route.distance              // CLLocationDistance in meters
let steps = route.steps                    // [MKRoute.Step]

for step in steps {
    print("\(step.instructions) — \(step.distance)m")
    // "Turn right on Main St — 450m"
}
```

---

## Part 8: Clustering Pattern

SwiftUI's declarative `Map` has no clustering modifier — clustering is UIKit-only. Set `clusteringIdentifier` on the `MKAnnotationView` you return from the delegate; views sharing an identifier collapse into an `MKClusterAnnotation`. To cluster in a SwiftUI app, wrap `MKMapView` in a `UIViewRepresentable`.

### MKMapView

```swift
func mapView(_ mapView: MKMapView, viewFor annotation: MKAnnotation) -> MKAnnotationView? {
    guard !(annotation is MKUserLocation) else { return nil }  // Keep the system blue dot

    if let cluster = annotation as? MKClusterAnnotation {
        let view = mapView.dequeueReusableAnnotationView(
            withIdentifier: "cluster",
            for: annotation
        ) as! MKMarkerAnnotationView
        view.markerTintColor = .systemBlue
        view.glyphText = "\(cluster.memberAnnotations.count)"
        return view
    }

    let view = mapView.dequeueReusableAnnotationView(
        withIdentifier: "pin",
        for: annotation
    ) as! MKMarkerAnnotationView
    view.clusteringIdentifier = "locations"
    view.markerTintColor = .systemRed
    return view
}
```

#### Clustering Requirements

1. All annotation views that should cluster MUST share the same `clusteringIdentifier`
2. Register every reuse identifier you dequeue — here both `"pin"` and `"cluster"`: `mapView.register(MKMarkerAnnotationView.self, forAnnotationViewWithReuseIdentifier: "pin")`. Dequeuing an unregistered identifier throws an exception
3. Clustering only activates when annotations physically overlap at the current zoom level
4. System manages cluster/uncluster animation automatically

---

## Part 9: Pre-Release Checklist

- [ ] Map loads and displays correctly
- [ ] Annotations appear at correct coordinates (lat/lng not swapped)
- [ ] Clustering works with a realistic number of annotations
- [ ] Search returns relevant results (resultTypes configured)
- [ ] Camera position controllable programmatically
- [ ] Memory stable when scrolling/zooming with many annotations
- [ ] User location shows correctly (authorization handled before display)
- [ ] Directions render as polyline overlay
- [ ] Map works in Dark Mode (map styles adapt automatically)
- [ ] Accessibility: VoiceOver announces map elements
- [ ] `setRegion` in `updateUIView` is guarded (if using MKMapView)
- [ ] MKLocalSearchCompleter reused (not recreated per keystroke)
- [ ] Annotation views reused via `dequeueReusableAnnotationView` (MKMapView)
- [ ] Look Around availability checked before displaying (`MKLookAroundSceneRequest`)

---

## Resources

**WWDC**: 2023-10043, 2024-10097

**Docs**: /mapkit, /mapkit/map

**Skills**: mapkit-ref, mapkit-diag, core-location
