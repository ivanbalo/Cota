import UIKit
import WebKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ app: UIApplication, didFinishLaunchingWithOptions o: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        app.isIdleTimerDisabled = true // la pantalla no se apaga pedaleando
        return true
    }
}

/// Dirección del servidor de Cota. Se guarda en el teléfono.
enum Servidor {
    static var url: URL? {
        get { UserDefaults.standard.string(forKey: "servidor").flatMap(leer) }
        set { UserDefaults.standard.set(newValue?.absoluteString, forKey: "servidor") }
    }
    /// Admite «cota.midominio.com» o la dirección completa. Solo acepta http en la red de casa.
    static func leer(_ texto: String) -> URL? {
        var t = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        if !t.lowercased().hasPrefix("http://") && !t.lowercased().hasPrefix("https://") { t = "https://" + t }
        guard let c = URLComponents(string: t), let h = c.host, h == "localhost" || h.contains(".") else { return nil }
        var r = URLComponents(); r.scheme = c.scheme?.lowercased(); r.host = h.lowercased(); r.port = c.port
        return r.url
    }
}

final class EscenaMovil: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let s = scene as? UIWindowScene else { return }
        let w = UIWindow(windowScene: s); w.rootViewController = PantallaMovil(); w.makeKeyAndVisible(); window = w
    }
}

/// Con «Duplicar pantalla» (AirPlay) o un cable, iOS crea esta segunda pantalla: la TV ve el entreno y el móvil sigue siendo el mando.
final class EscenaTele: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let s = scene as? UIWindowScene else { return }
        s.screen.overscanCompensation = .none
        let w = UIWindow(windowScene: s); w.rootViewController = PantallaTele(); w.isHidden = false; window = w
    }
    func sceneDidDisconnect(_ scene: UIScene) { window = nil }
}

final class PantallaTele: UIViewController, WKHTTPCookieStoreObserver, WKNavigationDelegate {
    private let web = WKWebView(frame: .zero, configuration: {
        let c = WKWebViewConfiguration(); c.websiteDataStore = .default(); c.mediaTypesRequiringUserActionForPlayback = []; return c
    }())
    private var sesion = ""
    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black; web.isOpaque = false; web.backgroundColor = .black; web.navigationDelegate = self
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.frame = view.bounds; web.autoresizingMask = [.flexibleWidth, .flexibleHeight]; view.addSubview(web)
        web.configuration.websiteDataStore.httpCookieStore.add(self)
        NotificationCenter.default.addObserver(self, selector: #selector(cargar), name: .cotaServidor, object: nil)
        cargar()
    }
    deinit { NotificationCenter.default.removeObserver(self) }
    @objc private func cargar() { if let u = Servidor.url { web.load(URLRequest(url: u.appendingPathComponent("tv"))) } }
    /// Al iniciar o cerrar sesión en el móvil, la TV se vuelve a cargar con esa cuenta.
    func cookiesDidChange(in store: WKHTTPCookieStore) {
        store.getAllCookies { [weak self] todas in
            guard let self, let h = Servidor.url?.host else { return }
            let s = todas.first { $0.name == "cota" && $0.domain == h }?.value ?? ""
            if s != self.sesion { self.sesion = s; self.cargar() }
        }
    }
    private func reintentar() { DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [weak self] in self?.cargar() } }
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { if (e as NSError).code != NSURLErrorCancelled { reintentar() } }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { cargar() }
}

extension Notification.Name { static let cotaServidor = Notification.Name("cotaServidor") }
