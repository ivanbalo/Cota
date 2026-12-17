import CoreBluetooth
import UIKit
import WebKit

/// Da a la página el mismo Bluetooth que tiene Chrome (navigator.bluetooth), hecho con CoreBluetooth. La parte de JavaScript está en bluetooth.js.
final class Puente: NSObject, WKScriptMessageHandlerWithReply, CBCentralManagerDelegate, CBPeripheralDelegate {
    typealias Fin = (Result<Any, Fallo>) -> Void
    struct Fallo: Error { var nombre: String, texto: String }

    weak var web: WKWebView?
    private weak var pantalla: UIViewController?
    private var central: CBCentralManager?
    private var alEncender: [(Fallo?) -> Void] = []
    private var vistos: [UUID: CBPeripheral] = [:]
    private var conectando: [UUID: [Fin]] = [:]
    private var porDescubrir: [UUID: Int] = [:]
    private var escrituras: [ObjectIdentifier: [Fin]] = [:]
    private var avisos: [ObjectIdentifier: [Fin]] = [:]
    private var lecturas: [ObjectIdentifier: [Fin]] = [:]
    private var lista: ListaAparatos?
    private var filtro: ((CBPeripheral, [String: Any]) -> Bool)?

    init(pantalla: UIViewController) { self.pantalla = pantalla }

    // MARK: Peticiones de la página
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage, replyHandler r: @escaping (Any?, String?) -> Void) {
        // Solo la página principal del servidor elegido puede usar el Bluetooth
        guard m.frameInfo.isMainFrame, let s = Servidor.url, m.frameInfo.securityOrigin.host == s.host, m.frameInfo.securityOrigin.protocol == s.scheme,
              let b = m.body as? [String: Any], let orden = b["m"] as? String else { return r(nil, "No permitido") }
        let fin: Fin = { res in
            switch res {
            case .success(let v): r(["ok": v], nil)
            case .failure(let e): r(["error": ["name": e.nombre, "message": e.texto]], nil)
            }
        }
        if orden == "conocidos" { return fin(.success(recordados.map { ["id": $0.key, "name": $0.value] })) }
        encendido { [weak self] fallo in
            guard let self else { return }
            if let fallo { return fin(.failure(fallo)) }
            switch orden {
            case "elegir": self.elegir(b["o"] as? [String: Any] ?? [:], fin)
            case "conectar": self.conectar(b["d"] as? String ?? "", fin)
            case "soltar": if let p = self.aparato(b["d"]) { self.central?.cancelPeripheralConnection(p) }; fin(.success(true))
            case "servicio": fin(self.servicio(b) == nil ? .failure(Fallo(nombre: "NotFoundError", texto: "El aparato no tiene ese servicio.")) : .success(true))
            case "caracteristica":
                guard let ch = self.caracteristica(b) else { return fin(.failure(Fallo(nombre: "NotFoundError", texto: "El aparato no tiene esa característica."))) }
                let p = ch.properties
                fin(.success(["read": p.contains(.read), "write": p.contains(.write), "writeWithoutResponse": p.contains(.writeWithoutResponse), "notify": p.contains(.notify), "indicate": p.contains(.indicate)]))
            case "avisar":
                guard let ch = self.caracteristica(b), let p = ch.service?.peripheral else { return fin(.failure(Self.cortada)) }
                let si = b["si"] as? Bool ?? true
                if ch.isNotifying == si { return fin(.success(true)) }
                self.avisos[ObjectIdentifier(ch), default: []].append(fin); p.setNotifyValue(si, for: ch)
            case "leer":
                guard let ch = self.caracteristica(b), let p = ch.service?.peripheral else { return fin(.failure(Self.cortada)) }
                self.lecturas[ObjectIdentifier(ch), default: []].append(fin); p.readValue(for: ch)
            case "escribir":
                guard let ch = self.caracteristica(b), let p = ch.service?.peripheral, let t = b["v"] as? String, let v = Data(base64Encoded: t) else { return fin(.failure(Self.cortada)) }
                let con = b["con"] as? Bool ?? true
                if ch.properties.contains(.write) && (con || !ch.properties.contains(.writeWithoutResponse)) {
                    self.escrituras[ObjectIdentifier(ch), default: []].append(fin); p.writeValue(v, for: ch, type: .withResponse)
                } else { p.writeValue(v, for: ch, type: .withoutResponse); fin(.success(true)) }
            default: fin(.failure(Fallo(nombre: "NotSupportedError", texto: orden)))
            }
        }
    }
    private static let cortada = Fallo(nombre: "NetworkError", texto: "La conexión se ha cortado.")

    /// Suelta todo al cargar otra página
    func reiniciar() {
        cerrarLista(nil)
        for p in vistos.values where p.state != .disconnected { central?.cancelPeripheralConnection(p) }
    }

    // MARK: Encendido y permiso
    private func encendido(_ f: @escaping (Fallo?) -> Void) {
        if central == nil { central = CBCentralManager(delegate: self, queue: .main) }
        if central!.state == .unknown || central!.state == .resetting { alEncender.append(f) } else { f(estado()) }
    }
    private func estado() -> Fallo? {
        switch central?.state {
        case .poweredOn: return nil
        case .unauthorized: return Fallo(nombre: "CotaError", texto: "Cota no tiene permiso para usar el Bluetooth. Actívalo en Ajustes del iPhone, Cota.")
        case .poweredOff: return Fallo(nombre: "CotaError", texto: "El Bluetooth del iPhone está apagado. Enciéndelo y prueba de nuevo.")
        default: return Fallo(nombre: "CotaError", texto: "Este aparato no puede usar Bluetooth.")
        }
    }
    func centralManagerDidUpdateState(_ c: CBCentralManager) {
        if c.state == .unknown || c.state == .resetting { return }
        let f = alEncender; alEncender = []; f.forEach { $0(estado()) }
        if c.state != .poweredOn { for p in vistos.values { perdido(p) } }
    }

    // MARK: Elegir aparato
    private func elegir(_ o: [String: Any], _ fin: @escaping Fin) {
        guard lista == nil, let pantalla, pantalla.presentedViewController == nil else { return fin(.failure(Fallo(nombre: "InvalidStateError", texto: "Ya hay una ventana abierta."))) }
        let filtros = o["filters"] as? [[String: Any]] ?? [], todos = o["acceptAllDevices"] as? Bool ?? false
        filtro = { p, ad in
            if todos { return true }
            let nombre = ad[CBAdvertisementDataLocalNameKey] as? String ?? p.name ?? "", serv = (ad[CBAdvertisementDataServiceUUIDsKey] as? [CBUUID] ?? []).map(Self.largo)
            return filtros.contains { f in
                if let n = f["name"] as? String, n != nombre { return false }
                if let n = f["namePrefix"] as? String, !nombre.hasPrefix(n) { return false }
                return (f["services"] as? [String] ?? []).allSatisfy { serv.contains($0.lowercased()) }
            }
        }
        let l = ListaAparatos()
        l.fin = { [weak self] p in
            guard let self else { return }
            self.central?.stopScan(); self.lista = nil; self.filtro = nil
            guard let p else { return fin(.failure(Fallo(nombre: "NotFoundError", texto: "No se ha elegido ningún aparato."))) }
            self.vistos[p.identifier] = p
            let n = l.nombres[p.identifier] ?? p.name ?? ""; var r = self.recordados; r[p.identifier.uuidString] = n; self.recordados = r
            fin(.success(["id": p.identifier.uuidString, "name": n]))
        }
        lista = l
        let nav = UINavigationController(rootViewController: l); nav.isModalInPresentation = true
        if let s = nav.sheetPresentationController { s.detents = [.medium(), .large()] }
        pantalla.present(nav, animated: true)
        // Los aparatos ya conectados al iPhone por otra app no se anuncian: se añaden a mano
        let fitness = [CBUUID(string: "1826"), CBUUID(string: "180D")]
        for p in central?.retrieveConnectedPeripherals(withServices: fitness) ?? [] { if let n = p.name { l.anadir(p, nombre: n, encaja: filtro?(p, [:]) ?? true) } }
        central?.scanForPeripherals(withServices: nil, options: nil)
    }
    private func cerrarLista(_ p: CBPeripheral?) { lista?.cerrar(p) }
    func centralManager(_ c: CBCentralManager, didDiscover p: CBPeripheral, advertisementData ad: [String: Any], rssi: NSNumber) {
        guard let l = lista, let n = ad[CBAdvertisementDataLocalNameKey] as? String ?? p.name, !n.isEmpty else { return }
        l.anadir(p, nombre: n, encaja: filtro?(p, ad) ?? true)
    }
    private var recordados: [String: String] {
        get { UserDefaults.standard.dictionary(forKey: "aparatos") as? [String: String] ?? [:] }
        set { UserDefaults.standard.set(newValue, forKey: "aparatos") }
    }

    // MARK: Conexión. Al conectar se descubren de una vez todos los servicios
    private func conectar(_ id: String, _ fin: @escaping Fin) {
        guard recordados[id] != nil, let u = UUID(uuidString: id), let p = vistos[u] ?? central?.retrievePeripherals(withIdentifiers: [u]).first else { return fin(.failure(Fallo(nombre: "NetworkError", texto: "El iPhone no recuerda ese aparato. Elígelo otra vez."))) }
        vistos[u] = p; p.delegate = self
        if p.state == .connected && conectando[u] == nil && porDescubrir[u] == nil { return fin(.success(true)) }
        let primero = conectando[u] == nil; conectando[u, default: []].append(fin)
        if primero { if p.state == .connected { p.discoverServices(nil) } else { central?.connect(p) } }
    }
    private func listo(_ p: CBPeripheral, _ r: Result<Any, Fallo>) { porDescubrir[p.identifier] = nil; (conectando.removeValue(forKey: p.identifier) ?? []).forEach { $0(r) } }
    func centralManager(_ c: CBCentralManager, didConnect p: CBPeripheral) { p.delegate = self; p.discoverServices(nil) }
    func centralManager(_ c: CBCentralManager, didFailToConnect p: CBPeripheral, error: Error?) { listo(p, .failure(Fallo(nombre: "NetworkError", texto: error?.localizedDescription ?? "No se ha podido conectar."))) }
    func centralManager(_ c: CBCentralManager, didDisconnectPeripheral p: CBPeripheral, error: Error?) { perdido(p) }
    private func perdido(_ p: CBPeripheral) {
        listo(p, .failure(Self.cortada))
        let suyas = Set((p.services ?? []).flatMap { $0.characteristics ?? [] }.map(ObjectIdentifier.init))
        for k in suyas {
            for f in (escrituras.removeValue(forKey: k) ?? []) + (avisos.removeValue(forKey: k) ?? []) + (lecturas.removeValue(forKey: k) ?? []) { f(.failure(Self.cortada)) }
        }
        enviar(["t": "fin", "d": p.identifier.uuidString])
    }
    func peripheral(_ p: CBPeripheral, didDiscoverServices error: Error?) {
        let s = p.services ?? []
        if let error { return listo(p, .failure(Fallo(nombre: "NetworkError", texto: error.localizedDescription))) }
        if s.isEmpty { return listo(p, .success(true)) }
        porDescubrir[p.identifier] = s.count; s.forEach { p.discoverCharacteristics(nil, for: $0) }
    }
    func peripheral(_ p: CBPeripheral, didDiscoverCharacteristicsFor s: CBService, error: Error?) {
        guard let n = porDescubrir[p.identifier] else { return }
        if n <= 1 { listo(p, .success(true)) } else { porDescubrir[p.identifier] = n - 1 }
    }
    func peripheral(_ p: CBPeripheral, didModifyServices s: [CBService]) { central?.cancelPeripheralConnection(p) } // la página vuelve a conectar y a descubrir

    // MARK: Datos
    func peripheral(_ p: CBPeripheral, didUpdateValueFor ch: CBCharacteristic, error: Error?) {
        let k = ObjectIdentifier(ch), v = (ch.value ?? Data()).base64EncodedString()
        if var l = lecturas[k], !l.isEmpty { // respuesta a una lectura
            let f = l.removeFirst(); lecturas[k] = l.isEmpty ? nil : l
            return f(error == nil ? .success(v) : .failure(Fallo(nombre: "NetworkError", texto: error!.localizedDescription)))
        }
        guard error == nil, let s = ch.service else { return }
        enviar(["t": "dato", "d": p.identifier.uuidString, "s": Self.largo(s.uuid), "c": Self.largo(ch.uuid), "v": v])
    }
    func peripheral(_ p: CBPeripheral, didWriteValueFor ch: CBCharacteristic, error: Error?) { siguiente(&escrituras, ch, error) }
    func peripheral(_ p: CBPeripheral, didUpdateNotificationStateFor ch: CBCharacteristic, error: Error?) { siguiente(&avisos, ch, error) }
    private func siguiente(_ d: inout [ObjectIdentifier: [Fin]], _ ch: CBCharacteristic, _ e: Error?) {
        let k = ObjectIdentifier(ch); guard var l = d[k], !l.isEmpty else { return }
        let f = l.removeFirst(); d[k] = l.isEmpty ? nil : l
        f(e == nil ? .success(true) : .failure(Fallo(nombre: "NetworkError", texto: e!.localizedDescription)))
    }
    private func enviar(_ o: [String: String]) {
        guard let j = try? JSONSerialization.data(withJSONObject: o), let t = String(data: j, encoding: .utf8) else { return }
        web?.evaluateJavaScript("window.__cotaBT&&__cotaBT(\(t))", completionHandler: nil)
    }

    // MARK: Búsquedas
    private func aparato(_ id: Any?) -> CBPeripheral? { (id as? String).flatMap(UUID.init(uuidString:)).flatMap { vistos[$0] } }
    private func servicio(_ b: [String: Any]) -> CBService? { aparato(b["d"])?.services?.first { Self.largo($0.uuid) == b["s"] as? String } }
    private func caracteristica(_ b: [String: Any]) -> CBCharacteristic? { servicio(b)?.characteristics?.first { Self.largo($0.uuid) == b["c"] as? String } }
    /// iOS acorta los identificadores estándar («1826»); la página usa siempre el largo
    static func largo(_ u: CBUUID) -> String {
        let t = u.uuidString.lowercased()
        return t.count == 4 ? "0000\(t)-0000-1000-8000-00805f9b34fb" : t.count == 8 ? "\(t)-0000-1000-8000-00805f9b34fb" : t
    }
}

/// Lista para elegir la bici o el pulsómetro
final class ListaAparatos: UITableViewController {
    var fin: ((CBPeripheral?) -> Void)?
    private(set) var nombres: [UUID: String] = [:]
    private var encajan: [CBPeripheral] = [], otros: [CBPeripheral] = []
    private var verTodos = false

    init() { super.init(style: .insetGrouped) }
    required init?(coder: NSCoder) { fatalError() }
    override func viewDidLoad() {
        super.viewDidLoad()
        title = "Buscando…"; tableView.register(UITableViewCell.self, forCellReuseIdentifier: "c")
        navigationItem.leftBarButtonItem = UIBarButtonItem(systemItem: .cancel, primaryAction: UIAction { [weak self] _ in self?.cerrar(nil) })
        navigationItem.rightBarButtonItem = UIBarButtonItem(title: "Ver todos", primaryAction: UIAction { [weak self] _ in self?.verTodos = true; self?.navigationItem.rightBarButtonItem = nil; self?.tableView.reloadData() })
    }
    func anadir(_ p: CBPeripheral, nombre: String, encaja: Bool) {
        nombres[p.identifier] = nombre
        if encajan.contains(p) || (!encaja && otros.contains(p)) { return }
        if encaja { encajan.append(p); otros.removeAll { $0 == p } } else { otros.append(p) }
        if isViewLoaded { tableView.reloadData() }
    }
    func cerrar(_ p: CBPeripheral?) { guard let f = fin else { return }; fin = nil; dismiss(animated: true); f(p) }
    private func fila(_ i: IndexPath) -> CBPeripheral { i.section == 0 ? encajan[i.row] : otros[i.row] }
    override func numberOfSections(in t: UITableView) -> Int { verTodos ? 2 : 1 }
    override func tableView(_ t: UITableView, numberOfRowsInSection s: Int) -> Int { s == 0 ? encajan.count : otros.count }
    override func tableView(_ t: UITableView, titleForHeaderInSection s: Int) -> String? { s == 0 ? "Elige tu aparato" : "Otros aparatos" }
    override func tableView(_ t: UITableView, titleForFooterInSection s: Int) -> String? { s == 0 ? "Si no sale, pedalea un poco y cierra la app de Stages y cualquier otra que use la bici. En un reloj Garmin, abre Carrera virtual." : nil }
    override func tableView(_ t: UITableView, cellForRowAt i: IndexPath) -> UITableViewCell {
        let c = t.dequeueReusableCell(withIdentifier: "c", for: i); var o = c.defaultContentConfiguration(); o.text = nombres[fila(i).identifier]; c.contentConfiguration = o; return c
    }
    override func tableView(_ t: UITableView, didSelectRowAt i: IndexPath) { cerrar(fila(i)) }
}
