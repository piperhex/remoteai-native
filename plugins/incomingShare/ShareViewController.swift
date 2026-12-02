import UIKit
import UniformTypeIdentifiers

final class ShareViewController: UIViewController {
    private var started = false
    private let files = FileManager.default

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard !started else { return }
        started = true
        let items = extensionContext?.inputItems.compactMap { $0 as? NSExtensionItem } ?? []
        let providers = items.flatMap { $0.attachments ?? [] }
        Task {
            do {
                try await store(providers)
                // Some hosts disallow launching the containing app. Its inbox is also drained on activation.
                if let wake = URL(string: "remoteai-inbox://received") {
                    extensionContext?.open(wake) { [weak self] opened in
                        DispatchQueue.main.async { self?.finishHandoff(opened: opened) }
                    }
                }
            } catch {
                extensionContext?.cancelRequest(withError: error)
            }
        }
    }

    private func finishHandoff(opened: Bool) {
        let labels = Bundle.main.object(forInfoDictionaryKey: "IncomingShareLabels") as? [String: [String: String]] ?? [:]
        let language = Bundle.preferredLocalizations(from: Array(labels.keys)).first ?? "en"
        guard !opened, let copy = labels[language] ?? labels["en"] else {
            extensionContext?.completeRequest(returningItems: nil)
            return
        }
        let alert = UIAlertController(title: copy["saved"], message: copy["resume"], preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: copy["done"], style: .default) { [weak self] _ in
            self?.extensionContext?.completeRequest(returningItems: nil)
        })
        present(alert, animated: true)
    }

    private func store(_ providers: [NSItemProvider]) async throws {
        guard !providers.isEmpty, let group = Bundle.main.object(forInfoDictionaryKey: "IncomingShareGroup") as? String,
              let container = files.containerURL(forSecurityApplicationGroupIdentifier: group) else {
            throw CocoaError(.fileNoSuchFile)
        }
        let root = container.appendingPathComponent("incoming-share")
        let id = UUID().uuidString
        let staging = root.appendingPathComponent("." + id)
        try files.createDirectory(at: staging, withIntermediateDirectories: true)
        defer { try? files.removeItem(at: staging) }
        var entries: [[String: Any]] = []
        for (index, provider) in providers.enumerated() {
            let entry = try await copy(provider, to: staging.appendingPathComponent(String(index)))
            entries.append(entry)
        }
        try JSONSerialization.data(withJSONObject: entries).write(to: staging.appendingPathComponent("files.json"))
        try files.moveItem(at: staging, to: root.appendingPathComponent(id))
    }

    private func copy(_ provider: NSItemProvider, to destination: URL) async throws -> [String: Any] {
        guard let identifier = provider.registeredTypeIdentifiers.first(where: {
            UTType($0)?.conforms(to: .data) == true && $0 != UTType.fileURL.identifier
        }) ?? provider.registeredTypeIdentifiers.first else { throw CocoaError(.fileReadUnknown) }
        return try await withCheckedThrowingContinuation { continuation in
            let accept: (URL?, Error?) -> Void = { url, error in
                do {
                    guard let url = url else { throw error ?? CocoaError(.fileReadUnknown) }
                    let values = try url.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey, .contentTypeKey])
                    guard values.isRegularFile == true else { throw CocoaError(.fileReadUnsupportedScheme) }
                    try FileManager.default.copyItem(at: url, to: destination)
                    let type = values.contentType ?? UTType(identifier)
                    var name = provider.suggestedName.map { ($0 as NSString).lastPathComponent } ?? url.lastPathComponent
                    if (name as NSString).pathExtension.isEmpty, let ext = type?.preferredFilenameExtension {
                        name += "." + ext
                    }
                    continuation.resume(returning: ["name": name, "size": values.fileSize ?? 0,
                        "mime": type?.preferredMIMEType ?? "application/octet-stream"])
                } catch { continuation.resume(throwing: error) }
            }
            if identifier == UTType.fileURL.identifier {
                provider.loadItem(forTypeIdentifier: identifier, options: nil) { item, error in accept(item as? URL, error) }
            } else {
                provider.loadFileRepresentation(forTypeIdentifier: identifier, completionHandler: accept)
            }
        }
    }
}
