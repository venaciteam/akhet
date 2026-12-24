import AppKit
import XCTest

@testable import Akhet

/// Les règles communes avec l'appli Windows : mêmes cas que dans
/// `windows/src/source.rs`, `prevision.rs`, `icone.rs` et `mod_claude.rs`.
final class AkhetTests: XCTestCase {
	private let base = 1_795_548_066_007.0

	private func date(_ iso: String) -> Date { ISO8601DateFormatter().date(from: iso)! }

	private func window(_ precise: Double, _ reset: String) -> UsageWindow {
		UsageWindow(usedPercent: Int(precise.rounded()), precisePercent: precise, resetAt: date(reset))
	}

	private func file(_ capturedAt: Double, _ source: String, _ percent: Double) -> Data {
		Data("""
		{"capturedAt":\(Int(capturedAt)),"source":"\(source)","five_hour":null,\
		"seven_day":{"usedPercent":\(Int(percent.rounded())),"precisePercent":\(percent),"resetAt":1795647600000}}
		""".utf8)
	}

	private var now: Date { Date(timeIntervalSince1970: base / 1000 + 60) }

	// MARK: - Fichier du mod

	func testLitLeFichierDuMod() throws {
		let reading = try XCTUnwrap(UsageSource.parse(file(base, "mod", 5.4), now: now))
		XCTAssertTrue(reading.isFromMod)
		XCTAssertNil(reading.data.fiveHour)
		XCTAssertEqual(reading.data.sevenDay, window(5.4, "2026-11-25T23:00:00Z"))
	}

	func testRefuseCeQuiNeVautRien() throws {
		XCTAssertNil(UsageSource.parse(Data("{\"capturedAt\":17979".utf8), now: now))
		XCTAssertNil(UsageSource.parse(Data("{\"capturedAt\":1795548066007,\"seven_day\":null}".utf8), now: now))
		let future = try XCTUnwrap(UsageSource.parse(file(base + 86_400_000, "mod", 5), now: now))
		XCTAssertEqual(future.data.capturedAt, now)
	}

	func testSeulLeModProuveUneReponseAValeursEgales() throws {
		var source = UsageSource()
		func isNew(_ offset: Double, _ origin: String, _ percent: Double) throws -> Bool {
			let reading = try XCTUnwrap(UsageSource.parse(file(base + offset, origin, percent), now: now))
			return source.accept(reading) != nil
		}
		XCTAssertTrue(try isNew(0, "statusline", 34))
		XCTAssertFalse(try isNew(1000, "statusline", 34))
		XCTAssertTrue(try isNew(2000, "mod", 34))
		XCTAssertTrue(try isNew(3000, "statusline", 35))
		XCTAssertFalse(try isNew(3000, "mod", 35))
	}

	// MARK: - Prévision

	func testLeSignalNeBasculePasPourUnPoint() throws {
		// 50 % à mi-semaine : 100 % au reset, pile à la limite.
		let reset = "2026-11-19T23:00:00Z"
		func judge(_ percent: Double, _ isWarning: Bool) throws -> Forecast {
			try XCTUnwrap(Forecast(
				window(percent, reset), key: .sevenDay, now: date("2026-11-16T11:00:00Z"),
				threshold: isWarning ? 100 - Forecast.margin : 100 + Forecast.margin
			))
		}
		XCTAssertEqual(try judge(50.5, false).outcome, .percentAtReset(100))
		XCTAssertTrue(try judge(51.5, false).reachesLimit)
		XCTAssertEqual(try judge(49.5, true).outcome, .limitReached(at: date(reset)))
		XCTAssertFalse(try judge(48.5, true).reachesLimit)
	}

	func testSansReponseLeRythmeRetombe() throws {
		let reset = "2026-11-25T23:00:00Z"
		let data = UsageData(capturedAt: date("2026-11-22T13:00:00Z"), fiveHour: nil, sevenDay: window(60, reset))
		var history = UsageHistory()
		history.add(.init(date: date("2026-11-22T05:00:00Z"), percent: 50, resetAt: date(reset)))
		history.add(.init(date: date("2026-11-22T13:00:00Z"), percent: 60, resetAt: date(reset)))
		func at(_ moment: String) -> Forecast? { Forecast.main(.sevenDay, of: data, history: history, now: date(moment)) }
		XCTAssertEqual(at("2026-11-22T13:00:00Z")?.reachesLimit, true)
		XCTAssertEqual(at("2026-11-22T23:00:00Z")?.outcome, .percentAtReset(60))
	}

	func testDebutDeSemaine() {
		let reset = "2026-11-25T23:00:00Z"
		let data = UsageData(capturedAt: date("2026-11-19T06:00:00Z"), fiveHour: nil, sevenDay: window(6, reset))
		let early = Forecast.main(.sevenDay, of: data, history: UsageHistory(), now: date("2026-11-19T06:00:00Z"))
		XCTAssertNil(early)
		let later = Forecast.main(.sevenDay, of: data, history: UsageHistory(), now: date("2026-11-19T08:00:00Z"))
		XCTAssertEqual(later?.reachesLimit, true)
		XCTAssertNil(Forecast.weekAverage(of: data, now: date("2026-11-19T08:00:00Z")))
	}

	func testFenetreRemiseAZero() {
		let expired = window(94, "2026-11-18T23:00:00Z")
		XCTAssertTrue(expired.isExpired(now: date("2026-11-18T23:00:00Z")))
		XCTAssertFalse(expired.isExpired(now: date("2026-11-18T22:59:59Z")))
	}

	func testLeJournalSauteUnRelevePerime() {
		let text = """
		{"7j":{"aff":5,"pct":5,"reset":"2026-11-25T23:00:00Z"},"t":"2026-11-19T07:00:00Z"}
		{"7j":{"aff":6,"pct":6.1,"reset":"2026-11-25T23:00:00Z"},"t":"2026-11-19T08:00:00Z"}
		{"maj":"vers 0.1.1","t":"2026-11-19T08:30:00Z"}
		{"7j":{"aff":57,"pct":57,"reset":"2026-10-21T23:00:00Z"},"t":"2026-10-19T21:41:38Z"}
		"""
		let history = UsageLog.history(from: text, now: date("2026-11-19T09:00:00Z"))
		XCTAssertEqual(history.points.map(\.percent), [5, 6.1])
	}

	func testUnReleveDejaNoteNeSeNotePasDeuxFois() {
		var history = UsageHistory()
		XCTAssertFalse(history.has(date("2026-11-19T08:00:00Z")))
		history.add(.init(date: date("2026-11-19T08:00:00Z"), percent: 6, resetAt: date("2026-11-25T23:00:00Z")))
		XCTAssertTrue(history.has(date("2026-11-19T08:00:00Z").addingTimeInterval(0.4)))
		XCTAssertFalse(history.has(date("2026-11-19T08:00:02Z")))
	}

	// MARK: - Mod et versions

	func testJugeLEtatDuMod() {
		let folder = URL(fileURLWithPath: "/Users/x/.claude/akhet-mod")
		func judge(_ version: String, _ enabled: Bool = true, _ from: String = "/Users/x/.claude/akhet-mod/") -> ClaudeMod.Status {
			ClaudeMod.judge(["version": version, "enabled": enabled, "readFromFolder": from], bundled: "0.2.0", folder: folder)
		}
		XCTAssertEqual(ClaudeMod.judge(nil, bundled: "0.2.0", folder: folder), .absent)
		XCTAssertEqual(judge("0.2.0", false), .absent)
		XCTAssertEqual(judge("0.2.0"), .installed)
		XCTAssertEqual(judge("0.1.9"), .outdated)
		XCTAssertEqual(judge("0.10.0"), .installed)
		XCTAssertEqual(judge("0.2.0", true, "/ailleurs"), .outdated)
	}

	func testComparaisonDesVersions() {
		XCTAssertTrue(isVersion("0.9.0", olderThan: "0.10.0"))
		XCTAssertTrue(isVersion("1.0", olderThan: "1.0.1"))
		XCTAssertFalse(isVersion("1.0.0", olderThan: "1.0.0"))
		XCTAssertFalse(isVersion("2.0.0", olderThan: "1.9.9"))
	}

	func testReponseDeGitHub() throws {
		let json = """
		{"tag_name":"v0.2.0","assets":[{"name":"Akhet-macOS.zip","digest":"sha256:ab",\
		"browser_download_url":"https://github.com/venaciteam/akhet/releases/download/v0.2.0/Akhet-macOS.zip"}]}
		"""
		let release = try JSONDecoder().decode(Updater.Release.self, from: Data(json.utf8))
		XCTAssertEqual(release.version, "0.2.0")
		XCTAssertEqual(release.assets.first?.digest, "sha256:ab")
	}

	// MARK: - Apparence

	private func icon(
		_ style: BarStyle, _ tint: BarTint, _ percent: Int? = 72, stale: Bool = false, warning: Bool = false
	) -> BarIcon {
		BarIcon(style: style, tint: tint, percent: percent, isStale: stale, isWarning: warning, isDarkBar: true)
	}

	func testLaCouleurSuitLePourcentageEtPasLePronostic() {
		for warning in [false, true] {
			XCTAssertEqual(icon(.gauge, .plum, 69, warning: warning).tone, .plum)
			XCTAssertNil(icon(.gauge, .neutral, 69, warning: warning).tone)
			for tint in BarTint.allCases {
				XCTAssertEqual(icon(.gauge, tint, 70, warning: warning).tone, .orange)
				XCTAssertEqual(icon(.gauge, tint, 89, warning: warning).tone, .orange)
				XCTAssertEqual(icon(.gauge, tint, 90, warning: warning).tone, .red)
				XCTAssertEqual(icon(.gauge, tint, 100, warning: warning).tone, .red)
				XCTAssertNil(icon(.gauge, tint, 95, stale: true, warning: warning).tone)
			}
		}
	}

	/// Le point, et lui seul, dit que la limite tombe avant le reset : dans tous
	/// les styles, même gris ou rouge.
	func testLePointSignaleLePronostic() throws {
		/// Pixels du rouge vif du point, qu'aucune autre couleur n'approche.
		func reds(_ image: NSImage) throws -> Int {
			let (width, height) = (Int(image.size.width) * 2, Int(image.size.height) * 2)
			let bitmap = try XCTUnwrap(NSBitmapImageRep(
				bitmapDataPlanes: nil, pixelsWide: width, pixelsHigh: height, bitsPerSample: 8, samplesPerPixel: 4,
				hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0
			))
			bitmap.size = image.size
			NSGraphicsContext.saveGraphicsState()
			NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
			image.draw(in: NSRect(origin: .zero, size: image.size))
			NSGraphicsContext.restoreGraphicsState()
			var count = 0
			for x in 0..<width {
				for y in 0..<height {
					guard let color = bitmap.colorAt(x: x, y: y), color.alphaComponent > 0.95 else { continue }
					if color.redComponent > 0.9, color.greenComponent < 0.35, color.blueComponent < 0.35 { count += 1 }
				}
			}
			return count
		}

		for style in BarStyle.allCases where style != .text {
			for (percent, stale) in [(46, false), (95, false), (46, true)] {
				XCTAssertEqual(try reds(icon(style, .plum, percent, stale: stale).image()), 0, "\(style)")
				XCTAssertGreaterThan(try reds(icon(style, .plum, percent, stale: stale, warning: true).image()), 60, "\(style)")
			}
		}
		XCTAssertGreaterThan(try reds(BarIcon.dotImage()), 60)
	}

	func testLeStyleTexteEcritCommeAvant() {
		func title(_ segments: [BarContent.Segment]) -> String { BarContent(segments: segments).title.string }

		let week = icon(.text, .neutral, 46, warning: true)
		// Le point d'alerte est une image, à la suite du pourcentage.
		XCTAssertEqual(title([.init(icon: week, countdown: "3h56")]), "3h56 | 46%\u{FFFC}")
		XCTAssertEqual(title([.init(icon: icon(.text, .plum, 7))]), "7%")
		XCTAssertEqual(title([.init(icon: icon(.text, .neutral, nil, stale: true))]), "Akhet —")
		XCTAssertEqual(
			title([
				.init(prefix: "5h", icon: icon(.text, .neutral, 46), countdown: "3h56"),
				.init(prefix: "7j", icon: icon(.text, .neutral, 72), countdown: "2j4h"),
			]),
			"5h 3h56|46% · 7j 2j4h|72%"
		)
	}
}
