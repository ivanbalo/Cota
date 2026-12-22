import UIKit
import WebKit

final class PantallaMovil: UIViewController, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    private var web: WKWebView!
    private var puente: Puente!
    private var descargas: [ObjectIdentifier: URL] = [:]
    private let imagenes = Imagenes()

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        let c = WKWebViewConfiguration()
        c.websiteDataStore = .default(); c.allowsInlineMediaPlayback = true; c.mediaTypesRequiringUserActionForPlayback = []
        c.applicationNameForUserAgent = "CotaiOS/1"
        puente = Puente(pantalla: self)
        if let f = Bundle.main.url(forResource: "bluetooth", withExtension: "js"), let js = try? String(contentsOf: f, encoding: .utf8) {
            c.userContentController.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        c.userContentController.addScriptMessageHandler(puente, contentWorld: .page, name: "cotaBT")
        imagenes.pantalla = self; c.userContentController.add(imagenes, name: "cotaImg")
        web = WKWebView(frame: .zero, configuration: c); puente.web = web
        web.isOpaque = false; web.backgroundColor = .black; web.scrollView.backgroundColor = .black
        web.navigationDelegate = self; web.uiDelegate = self
        web.translatesAutoresizingMaskIntoConstraints = false; view.addSubview(web)
        let g = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([web.topAnchor.constraint(equalTo: g.topAnchor), web.bottomAnchor.constraint(equalTo: g.bottomAnchor),
                                     web.leadingAnchor.constraint(equalTo: g.leadingAnchor), web.trailingAnchor.constraint(equalTo: g.trailingAnchor)])
    }
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        if web.url == nil && presentedViewController == nil { abrir() }
    }
    private func abrir() { if let u = Servidor.url { web.load(URLRequest(url: u)) } else { pedirServidor() } }

    private func pedirServidor(_ aviso: String? = nil) {
        let a = UIAlertController(title: "Dirección de Cota", message: aviso ?? "Escribe la dirección de tu servidor, por ejemplo cota.midominio.com", preferredStyle: .alert)
        a.addTextField { t in t.keyboardType = .URL; t.autocapitalizationType = .none; t.autocorrectionType = .no; t.placeholder = "cota.midominio.com"; t.text = Servidor.url?.absoluteString }
        a.addAction(UIAlertAction(title: "Abrir", style: .default) { [weak self, weak a] _ in
            guard let self else { return }
            guard let u = Servidor.leer(a?.textFields?.first?.text ?? "") else { return self.pedirServidor("Esa dirección no vale. Escríbela así: cota.midominio.com") }
            Servidor.url = u; NotificationCenter.default.post(name: .cotaServidor, object: nil); self.web.load(URLRequest(url: u))
        })
        present(a, animated: true)
    }

    // MARK: Navegación
    func webView(_ w: WKWebView, didCommit n: WKNavigation!) { puente.reiniciar() } // página nueva: se suelta la bici que tuviera la anterior
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) {
        let c = (e as NSError).code; if c == NSURLErrorCancelled || c == 102 { return }
        guard presentedViewController == nil else { return }
        let a = UIAlertController(title: "No se puede abrir Cota", message: e.localizedDescription, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Reintentar", style: .default) { [weak self] _ in self?.abrir() })
        a.addAction(UIAlertAction(title: "Cambiar la dirección", style: .default) { [weak self] _ in self?.pedirServidor() })
        present(a, animated: true)
    }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { puente.reiniciar(); abrir() }
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler d: @escaping (WKNavigationActionPolicy) -> Void) {
        if a.shouldPerformDownload { return d(.download) }
        if let u = a.request.url, let s = u.scheme, !["http", "https", "about", "blob", "data"].contains(s) { UIApplication.shared.open(u); return d(.cancel) }
        d(.allow)
    }
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
        if let u = a.request.url { if u.host == Servidor.url?.host { w.load(a.request) } else { UIApplication.shared.open(u) } }
        return nil
    }

    // MARK: Avisos de la página
    private func aviso(_ m: String, _ botones: [UIAlertAction]) {
        let a = UIAlertController(title: nil, message: m, preferredStyle: .alert); botones.forEach(a.addAction); (presentedViewController ?? self).present(a, animated: true)
    }
    func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler h: @escaping () -> Void) {
        aviso(m, [UIAlertAction(title: "Aceptar", style: .default) { _ in h() }])
    }
    func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler h: @escaping (Bool) -> Void) {
        aviso(m, [UIAlertAction(title: "Cancelar", style: .cancel) { _ in h(false) }, UIAlertAction(title: "Aceptar", style: .default) { _ in h(true) }])
    }

    // MARK: Descargas (entrenos en FIT, rutas): se abre el menú de compartir
    func webView(_ w: WKWebView, navigationAction a: WKNavigationAction, didBecome d: WKDownload) { d.delegate = self }
    func webView(_ w: WKWebView, navigationResponse r: WKNavigationResponse, didBecome d: WKDownload) { d.delegate = self }
    func download(_ d: WKDownload, decideDestinationUsing r: URLResponse, suggestedFilename n: String, completionHandler h: @escaping (URL?) -> Void) {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let f = dir.appendingPathComponent((n as NSString).lastPathComponent); descargas[ObjectIdentifier(d)] = f; h(f)
    }
    func downloadDidFinish(_ d: WKDownload) {
        guard let f = descargas.removeValue(forKey: ObjectIdentifier(d)) else { return }
        // una imagen va como foto, para que el menú ofrezca «Guardar imagen» y vaya a Fotos
        if ["jpg", "jpeg", "png"].contains(f.pathExtension.lowercased()), let im = UIImage(contentsOfFile: f.path) { compartir([im]) } else { compartir([f]) }
    }
    func compartir(_ cosas: [Any]) {
        let v = UIActivityViewController(activityItems: cosas, applicationActivities: nil)
        v.popoverPresentationController?.sourceView = view; v.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
        (presentedViewController ?? self).present(v, animated: true)
    }
    func download(_ d: WKDownload, didFailWithError e: Error, resumeData: Data?) { descargas.removeValue(forKey: ObjectIdentifier(d)) }
}

/// Imágenes de los entrenos que manda la página: se abre el menú de compartir del iPhone, con «Guardar imagen» para dejarlas en Fotos
final class Imagenes: NSObject, WKScriptMessageHandler {
    weak var pantalla: PantallaMovil?
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard m.frameInfo.isMainFrame, let s = Servidor.url, m.frameInfo.securityOrigin.host == s.host,
              let b = m.body as? [String: Any], let l = b["imgs"] as? [String] else { return }
        let fotos: [UIImage] = l.prefix(10).compactMap { t in
            guard let i = t.firstIndex(of: ","), let d = Data(base64Encoded: String(t[t.index(after: i)...])) else { return nil }
            return UIImage(data: d)
        }
        if !fotos.isEmpty { pantalla?.compartir(fotos) }
    }
}
