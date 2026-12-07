// @polsia:user-owned — brani scaricati per l'ascolto offline, come «La tua musica» del sito.
// I file arrivano dalle route di download del sito (POST, corpo binario + intestazione x-solco-download
// in base64) e restano in Application Support/Offline con un indice JSON. Sono legati all'account che
// li ha scaricati: all'uscita o con un altro account l'elenco si svuota (come device-owner.ts del sito).
import Foundation

struct OfflineItem: Codable, Identifiable, Hashable {
    let meta: OfflineDownloadMeta
    let fileName: String
    let artworkUrl: String?
    let savedAt: Date

    var id: String { meta.downloadKey }
}

@MainActor
final class OfflineStore: ObservableObject {
    static let shared = OfflineStore()

    @Published private(set) var items: [OfflineItem] = []
    @Published private(set) var downloading: Set<String> = []
    @Published var message: String?

    private let ownerKey = "solco.offline.owner"
    private var folder: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return base.appendingPathComponent("Offline", isDirectory: true)
    }
    private var indexURL: URL { folder.appendingPathComponent("index.json") }

    private init() {
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        var url = folder
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? url.setResourceValues(values)
        if let data = try? Data(contentsOf: indexURL),
           let decoded = try? JSONDecoder().decode([OfflineItem].self, from: data) {
            items = decoded
        }
    }

    func contains(_ key: String) -> Bool { items.contains { $0.id == key } }

    func fileURL(for item: OfflineItem) -> URL { folder.appendingPathComponent(item.fileName) }

    /// I file sono dell'account che li ha scaricati: un altro account (o nessuno) non li vede.
    func claim(userID: String?) {
        let owner = UserDefaults.standard.string(forKey: ownerKey)
        if let userID {
            if let owner, owner != userID { removeAll() }
            UserDefaults.standard.set(userID, forKey: ownerKey)
        } else if owner != nil {
            removeAll()
            UserDefaults.standard.removeObject(forKey: ownerKey)
        }
    }

    func download(path: String, key: String, artworkUrl: String?) async {
        guard !downloading.contains(key), !contains(key) else { return }
        downloading.insert(key)
        defer { downloading.remove(key) }
        do {
            let (status, data, headers) = try await APIClient.shared.download(path: path)
            guard (200..<300).contains(status),
                  let encoded = headers["x-solco-download"],
                  let metaData = Data(base64Encoded: encoded),
                  let meta = try? JSONDecoder().decode(OfflineDownloadMeta.self, from: metaData) else {
                let body = try? APIClient.shared.decodeBody(ApiErrorBody.self, from: data)
                message = body?.message ?? (status == 401
                    ? "Accedi dal Profilo per scaricare i brani."
                    : "Download non riuscito. Riprova più tardi.")
                return
            }
            let ext = meta.mimeType.contains("mp4") || meta.mimeType.contains("m4a") ? "m4a"
                : meta.mimeType.contains("ogg") ? "ogg" : "mp3"
            let fileName = "\(UUID().uuidString).\(ext)"
            try data.write(to: folder.appendingPathComponent(fileName), options: .atomic)
            items.insert(OfflineItem(meta: meta, fileName: fileName, artworkUrl: artworkUrl, savedAt: Date()), at: 0)
            save()
            message = "«\(meta.title)» è disponibile offline."
        } catch {
            message = "Download non riuscito: controlla la connessione."
        }
    }

    func remove(_ item: OfflineItem) {
        try? FileManager.default.removeItem(at: fileURL(for: item))
        items.removeAll { $0.id == item.id }
        save()
    }

    func removeAll() {
        for item in items { try? FileManager.default.removeItem(at: fileURL(for: item)) }
        items = []
        save()
    }

    func track(for item: OfflineItem) -> AudiusTrack {
        .site(
            id: item.id,
            title: item.meta.title,
            artist: item.meta.artist ?? item.meta.album,
            artworkUrl: item.artworkUrl,
            durationSeconds: item.meta.durationSeconds,
            playback: TrackPlayback(kind: .offline, stream: fileURL(for: item).path, qualifiedId: item.id, isLive: false)
        )
    }

    private func save() {
        if let data = try? JSONEncoder().encode(items) { try? data.write(to: indexURL, options: .atomic) }
    }
}
