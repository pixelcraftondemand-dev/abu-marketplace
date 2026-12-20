import SwiftUI
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    private static weak var current: CAPBridgeViewController?

    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        let controller = CAPBridgeViewController()
        Self.current = controller
        return controller
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}

    /// Opens a tapped shop link, such as a product someone shared on WhatsApp, inside the app.
    static func open(link: URL?) {
        guard let link = link, link.scheme == "https", link.host == "www.abumarketplace.shop" else { return }
        DispatchQueue.main.async {
            guard let controller = current else { return }
            controller.loadViewIfNeeded()
            controller.bridge?.webView?.load(URLRequest(url: link))
        }
    }
}
