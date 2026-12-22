// swift-tools-version: 6.0
import PackageDescription

let package = Package(
	name: "Akhet",
	platforms: [.macOS(.v14)],
	targets: [
		.executableTarget(
			name: "Akhet",
			path: "Sources/Akhet",
			// Le mode Swift 5 suffit ici : l'app est mono-thread côté UI et
			// n'a aucune dépendance externe. Le mode 6 n'apporterait que du
			// bruit de conformité Sendable sur des types de valeur triviaux.
			swiftSettings: [.swiftLanguageMode(.v5)]
		),
		.testTarget(
			name: "AkhetTests",
			dependencies: ["Akhet"],
			path: "Tests/AkhetTests",
			swiftSettings: [.swiftLanguageMode(.v5)]
		),
	]
)
