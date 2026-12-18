/* =========================================================================
   MODULACIÓN — ¿Las paradas y arranques de cada línea siguieron las reglas?
   Fuente: Excel «DB Modulación» (hoja «Registro Eventos», tabla tblEventos;
   hojas «Envasado» y «Parámetros» para los hL de la planta y los factores).

   Reglas con respecto a la llenadora de la línea:
     Parada:   lavadora 1 h antes · paster 1 h después · agua a la misma hora
     Arranque: lavadora 3 h antes · paster 1 h antes   · agua a la misma hora
   El Excel no trae la hora del agua: se toma su «Desviación consumo agua»
   (0 m³ = el agua se cortó/abrió con la llenadora).

   Solo lee el Excel; no cambia ningún otro dato de T-minus. Lo leído queda
   en este navegador (localStorage) y viaja en el paquete de la semana.
   ========================================================================= */
(function () {
  const LS = "planDbModulacion";
  const LS_CFG = "planDbModulacionCfg";
  const LINEAS = ["L5", "L7", "L8", "L9"];
  // Minutos con respecto a la hora de la llenadora (negativo = antes).
  const REGLAS = {
    Parada: { lav: -60, pas: 60 },
    Arranque: { lav: -180, pas: -60 },
  };
  const COMP = { lav: "Lavadora", pas: "Paster", agua: "Agua" };
  const CFG_DEF = { tol: 15 };

  let DB = null; // { archivo, cargado, factorVapor, factorAgua, eventos:[], envasado:{fecha:hl} }
  let S = { vista: "cumplimiento", mes: null, linea: "todas", evento: "todos", dia: null, semana: null, mesCausa: null };
  let msg = "";

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const nf = (x, d) => (x == null || !isFinite(x) ? "—" : Number(x).toLocaleString("es-CO", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }));
  const norm = (s) => String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const DIAS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

  /* ------------------------------------------------------------ guardar */
  function leerLS(k, def) {
    try {
      const v = JSON.parse(localStorage.getItem(k) || "null");
      return v == null ? def : v;
    } catch (_) {
      return def;
    }
  }
  function cfg() {
    const c = Object.assign({}, CFG_DEF, leerLS(LS_CFG, {}));
    c.tol = Math.max(0, Math.min(180, Number(c.tol)));
    if (!isFinite(c.tol)) c.tol = CFG_DEF.tol;
    return c;
  }
  function recuperar() {
    if (DB) return DB;
    const v = leerLS(LS, null);
    DB = v && Array.isArray(v.eventos) ? v : null;
    return DB;
  }

  /* ------------------------------------------------------------ leer el Excel */
  // Fecha de Excel (número de serie) → "AAAA-MM-DD" sin pasar por la zona horaria.
  function diaDe(v) {
    if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 10);
    if (typeof v === "number" && isFinite(v) && v > 1) return new Date(Math.round((Math.floor(v) - 25569) * 86400000)).toISOString().slice(0, 10);
    const m = String(v || "").match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    const n = String(v || "").match(/(\d{4})-(\d{2})-(\d{2})/);
    return n ? n[0] : null;
  }
  // Hora de Excel (fracción del día, o fecha con hora) → minutos desde 00:00.
  function minDe(v) {
    if (typeof v === "number" && isFinite(v)) return Math.round((v - Math.floor(v)) * 1440) % 1440;
    if (v instanceof Date && !isNaN(v)) return v.getUTCHours() * 60 + v.getUTCMinutes();
    const m = String(v || "").match(/^\s*(\d{1,2}):(\d{2})/);
    return m ? (Number(m[1]) * 60 + Number(m[2])) % 1440 : null;
  }
  const numDe = (v) => {
    if (typeof v === "number") return isFinite(v) ? v : null;
    const t = v == null ? "" : String(v).trim().replace(",", ".");
    return t !== "" && isFinite(Number(t)) ? Number(t) : null;
  };

  function hoja(wb, nombre) {
    const n = norm(nombre);
    const k = wb.SheetNames.find((s) => norm(s) === n) || wb.SheetNames.find((s) => norm(s).includes(n));
    if (!k) return null;
    const ws = wb.Sheets[k];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
    // Fila de Excel de aoa[0] (la hoja puede empezar más abajo de la fila 1).
    aoa.fila0 = ws["!ref"] ? XLSX.utils.decode_range(ws["!ref"]).s.r + 1 : 1;
    return aoa;
  }
  function encabezado(aoa, requeridas) {
    for (let r = 0; r < Math.min(aoa.length, 30); r++) {
      const fila = (aoa[r] || []).map(norm);
      if (requeridas.every((h) => fila.includes(h))) return { r, col: (h) => fila.indexOf(norm(h)) };
    }
    return null;
  }

  function leerLibro(wb, archivo) {
    const reg = hoja(wb, "Registro Eventos");
    if (!reg) throw new Error("no tiene la hoja «Registro Eventos».");
    const H = encabezado(reg, ["fecha", "linea", "evento", "hora llenadora"]);
    if (!H) throw new Error("la hoja «Registro Eventos» no tiene las columnas Fecha, Línea, Evento y Hora Llenadora.");
    const c = (h) => H.col(h);
    const C = {
      fecha: c("Fecha"), linea: c("Línea"), evento: c("Evento"), causa: c("Causa"),
      llen: c("Hora Llenadora"), lav: c("Hora Vapor Lavadora"), pas: c("Hora Vapor Paster"),
      kgLav: c("Vapor Lavadora (kg)"), minLav: c("Tiempo Lavadora (min)"), kgPas: c("Vapor Paster (kg)"), minPas: c("Tiempo Paster (min)"),
      kg: c("Vapor total (kg)"), agua: c("Agua (m3)"), hl: c("Hl Planta día"), obs: c("Observaciones"), mes: c("Mes"),
    };
    // Cosas del Excel que hacen que sus propios resúmenes no cuadren (se listan
    // en la vista; T-minus sí las cuenta bien).
    const revisar = [];
    const NOMBRE = { kgLav: "Vapor Lavadora (kg)", minLav: "Tiempo Lavadora (min)", kgPas: "Vapor Paster (kg)", minPas: "Tiempo Paster (min)", kg: "Vapor total (kg)", agua: "Agua (m3)" };
    const v = (fila, k) => (C[k] >= 0 ? fila[C[k]] : null);
    const eventos = [];
    for (let r = H.r + 1; r < reg.length; r++) {
      const f = reg[r] || [];
      const dia = diaDe(v(f, "fecha"));
      const evento = String(v(f, "evento") || "").trim();
      if (!dia || !evento || norm(evento) === "sin evento") continue;
      const linea = String(v(f, "linea") || "").trim().toUpperCase().replace(/^L\s*/, "L");
      const fila = r + reg.fila0;
      Object.keys(NOMBRE).forEach((k) => {
        const x = v(f, k);
        if (typeof x === "string" && x.trim() !== "" && isFinite(Number(x.trim().replace(",", "."))))
          revisar.push({ fila, txt: `«${NOMBRE[k]}» = ${x.trim()} está escrito como texto: los totales del Excel no lo suman (T-minus sí).` });
      });
      const mes = diaDe(v(f, "mes"));
      if (mes && mes !== dia.slice(0, 8) + "01")
        revisar.push({ fila, txt: `«Mes» dice ${mes.slice(8, 10)}/${mes.slice(5, 7)}/${mes.slice(0, 4)} y debería ser 01/${dia.slice(5, 7)}/${dia.slice(0, 4)}: el «Dashboard Causas» del Excel no cuenta esta fila (T-minus toma el mes de la fecha).` });
      if (/^(arranque|parada)$/.test(norm(evento)) && minDe(v(f, "llen")) == null)
        revisar.push({ fila, txt: `${linea} ${evento} del ${dia.slice(8, 10)}/${dia.slice(5, 7)} sin «Hora Llenadora»: no se pueden revisar sus reglas.` });
      const kgLav = numDe(v(f, "kgLav"));
      const kgPas = numDe(v(f, "kgPas"));
      let kg = numDe(v(f, "kg"));
      if (kg == null && (kgLav != null || kgPas != null)) kg = (kgLav || 0) + (kgPas || 0);
      eventos.push({
        dia, linea, evento: norm(evento) === "arranque" ? "Arranque" : norm(evento) === "parada" ? "Parada" : evento,
        causa: String(v(f, "causa") || "").trim(),
        llen: minDe(v(f, "llen")), lav: minDe(v(f, "lav")), pas: minDe(v(f, "pas")),
        kgLav, minLav: numDe(v(f, "minLav")), kgPas, minPas: numDe(v(f, "minPas")), kg,
        agua: numDe(v(f, "agua")), hl: numDe(v(f, "hl")),
        obs: String(v(f, "obs") || "").trim(),
      });
    }
    if (!eventos.length) throw new Error("no se encontró ningún arranque ni parada en «Registro Eventos».");
    // hL envasados de la planta por día (hoja «Envasado», tabla tblEnvasado).
    const envasado = {};
    const env = hoja(wb, "Envasado");
    const HE = env && encabezado(env, ["fecha", "hl planta dia"]);
    if (HE)
      for (let r = HE.r + 1; r < env.length; r++) {
        const f = env[r] || [];
        const d = diaDe(f[HE.col("Fecha")]);
        const hl = numDe(f[HE.col("Hl Planta día")]);
        if (d && hl != null) envasado[d] = hl;
      }
    // Si un día no está en «Envasado» se usa el hL que trae el propio evento.
    eventos.forEach((e) => {
      if (envasado[e.dia] == null && e.hl != null) envasado[e.dia] = e.hl;
    });
    // Factores (hoja «Parámetros»).
    let factorVapor = 2.18;
    let factorAgua = 10;
    const par = hoja(wb, "Parámetros");
    (par || []).forEach((f) => {
      (f || []).forEach((x, i) => {
        const t = norm(x);
        const val = numDe(f[i + 1]);
        if (val == null) return;
        if (t === "factor energia vapor") factorVapor = val;
        if (t === "factor agua") factorAgua = val;
      });
    });
    eventos.sort((a, b) => (a.dia < b.dia ? -1 : a.dia > b.dia ? 1 : (a.llen || 0) - (b.llen || 0)));
    return { archivo, cargado: new Date().toISOString(), factorVapor, factorAgua, eventos, envasado, revisar, hoja: "Registro Eventos" };
  }

  function cargarArchivo(file, cb) {
    msg = "Leyendo " + file.name + "…";
    pintarTodo();
    const rd = new FileReader();
    rd.onload = () => {
      try {
        if (typeof XLSX === "undefined") throw new Error("la librería de Excel no cargó; recargue la página.");
        const wb = XLSX.read(new Uint8Array(rd.result), { type: "array" });
        const nuevo = leerLibro(wb, file.name);
        try {
          localStorage.setItem(LS, JSON.stringify(nuevo));
        } catch (e) {
          console.error(e);
          msg = "Se leyó, pero no se pudo guardar en este navegador: al cerrar la página hay que volver a cargarlo.";
        }
        DB = nuevo;
        if (!/no se pudo/i.test(msg)) msg = "";
        S.mes = S.dia = S.semana = S.mesCausa = null;
        if (window.DatosEntrada && DatosEntrada.registrar) DatosEntrada.registrar("mod", { nombre: file.name });
        cb && cb(null);
      } catch (e) {
        console.error(e);
        msg = "Error: «" + file.name + "» " + e.message + " ¿Es el Excel «DB Modulación»?";
        cb && cb(e);
      }
      pintarTodo();
    };
    rd.onerror = () => {
      msg = "Error: no se pudo leer «" + file.name + "».";
      cb && cb(new Error(msg));
      pintarTodo();
    };
    rd.readAsArrayBuffer(file);
  }

  /* ------------------------------------------------------------ reglas */
  const hhmm = (m) => (m == null ? "—" : `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
  // Diferencia en minutos, llevada a −12 h … +12 h (la lavadora de un arranque
  // a las 05:00 abre a las 02:00, o a las 23:00 del día anterior).
  const difMin = (a, b) => {
    let d = (a - b) % 1440;
    if (d > 720) d -= 1440;
    if (d <= -720) d += 1440;
    return d;
  };
  const durTxt = (m) => {
    m = Math.abs(Math.round(m));
    return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? " " + (m % 60) + " min" : ""}` : `${m} min`;
  };

  // Devuelve { regla, comps:{lav,pas,agua}, cumple:true|false|null }.
  // Cada comp: { estado: "ok"|"mas"|"menos"|"sin"|"na", real, meta, desv, txt }
  //   mas   = fuera de regla gastando servicio (abrió antes / cerró después)
  //   menos = fuera de regla del otro lado (abrió tarde / cerró antes)
  function evaluar(e, tol) {
    const regla = REGLAS[e.evento];
    const out = { regla: !!regla, comps: {}, cumple: null };
    if (!regla) return out;
    const arr = e.evento === "Arranque";
    ["lav", "pas"].forEach((k) => {
      if (k === "lav" && e.linea === "L9" && e.lav == null) return (out.comps.lav = { estado: "na", txt: "L9 no tiene lavadora" });
      if (e.llen == null || e[k] == null) return (out.comps[k] = { estado: "sin", txt: e.llen == null ? "Sin hora de la llenadora" : "Sin hora en el Excel" });
      const meta = (((e.llen + regla[k]) % 1440) + 1440) % 1440;
      const desv = difMin(e[k], meta); // + = después de la regla
      const verbo = arr ? "abrió" : "cerró";
      let estado = "ok";
      if (Math.abs(desv) > tol) estado = (arr ? desv < 0 : desv > 0) ? "mas" : "menos";
      const txt =
        estado === "ok"
          ? desv === 0
            ? `${verbo} a la hora de la regla`
            : `${verbo} ${durTxt(desv)} ${desv < 0 ? "antes" : "después"} (dentro de la tolerancia)`
          : `${verbo} ${durTxt(desv)} ${desv < 0 ? "antes" : "después"} de la regla` + (estado === "mas" ? " · gasto de vapor de más" : arr ? " · arrancó tarde" : " · se apagó antes de tiempo");
      out.comps[k] = { estado, real: e[k], meta, desv, txt };
    });
    if (e.agua == null) out.comps.agua = { estado: "sin", corto: "sin dato", txt: "Sin dato de agua" };
    else if (e.agua > 0) out.comps.agua = { estado: "mas", desv: e.agua, corto: `${nf(e.agua, 2)} m³`, txt: `${nf(e.agua, 2)} m³ de desviación de agua: no se ${arr ? "abrió" : "cortó"} a la misma hora que la llenadora` };
    else out.comps.agua = { estado: "ok", desv: 0, corto: "0 m³", txt: `Sin desviación de agua: se ${arr ? "abrió" : "cortó"} con la llenadora` };
    const ev = Object.values(out.comps).filter((c) => c.estado !== "na" && c.estado !== "sin");
    out.cumple = ev.length ? ev.every((c) => c.estado === "ok") : null;
    return out;
  }

  /* ------------------------------------------------------------ cálculos */
  const mesDe = (dia) => dia.slice(0, 7);
  const nombreMes = (m) => {
    const [y, mm] = m.split("-").map(Number);
    return `${MESES[mm - 1].charAt(0).toUpperCase() + MESES[mm - 1].slice(1)} ${y}`;
  };
  const fechaTxt = (dia) => {
    const d = new Date(dia + "T12:00:00Z");
    return `${DIAS[d.getUTCDay()]} ${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;
  };
  // Semana ISO (lunes a domingo; la semana 1 es la que tiene el primer jueves del año).
  function semanaIso(dia) {
    const d = new Date(dia + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 3); // jueves de esa semana
    const y = d.getUTCFullYear();
    const ene4 = new Date(Date.UTC(y, 0, 4));
    const lunes1 = ene4.getTime() - ((ene4.getUTCDay() + 6) % 7) * 86400000;
    const n = 1 + Math.floor((d.getTime() - lunes1) / (7 * 86400000));
    return `${y}-S${String(n).padStart(2, "0")}`;
  }
  function lunesDe(dia) {
    const d = new Date(dia + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d.toISOString().slice(0, 10);
  }
  const masDias = (dia, n) => {
    const d = new Date(dia + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const hlDe = (dias) => dias.reduce((s, d) => s + (Number(DB.envasado[d]) || 0), 0);
  const mjHl = (kg, hl) => (hl > 0 && kg != null ? (kg * DB.factorVapor) / hl : null);
  // hL/hL de agua como en el Excel: m³ × factor agua ÷ hL del día.
  const hlHlExcel = (m3, hl) => (hl > 0 && m3 != null ? (m3 * DB.factorAgua) / hl : null);

  function resumen(lista, tol) {
    const r = { n: 0, eval: 0, cumple: 0, lav: [0, 0], pas: [0, 0], agua: [0, 0], kg: 0, m3: 0, minFuera: 0, sinRegla: 0 };
    lista.forEach((e) => {
      r.n++;
      r.kg += Number(e.kg) || 0;
      r.m3 += Number(e.agua) || 0;
      const x = evaluar(e, tol);
      if (!x.regla) return r.sinRegla++;
      if (x.cumple == null) return;
      r.eval++;
      if (x.cumple) r.cumple++;
      ["lav", "pas", "agua"].forEach((k) => {
        const c = x.comps[k];
        if (!c || c.estado === "na" || c.estado === "sin") return;
        r[k][1]++;
        if (c.estado === "ok") r[k][0]++;
        else if (k !== "agua") r.minFuera += Math.max(0, Math.abs(c.desv) - tol);
      });
    });
    return r;
  }
  const pct = (a, b) => (b ? Math.round((a / b) * 100) + " %" : "—");

  /* ------------------------------------------------------------ pintar */
  const VISTAS = [
    ["cumplimiento", "Cumplimiento de reglas"],
    ["diario", "Reporte diario"],
    ["semanal", "Reporte semanal"],
    ["causas", "Por causa"],
  ];
  const chip = (on, attr, val, txt, title) => `<button class="pc-chip ${on ? "on" : ""}" ${attr}="${esc(val)}"${title ? ` title="${esc(title)}"` : ""}>${esc(txt)}</button>`;
  const estadoIco = { ok: "✓", mas: "✗", menos: "!", sin: "·", na: "–" };
  function celdaComp(c, real, meta) {
    if (!c) return `<td class="dm-c dm-na">–</td>`;
    const horas = real != null && meta != null ? `<b>${hhmm(real)}</b> <small>regla ${hhmm(meta)}</small>` : "";
    const desv = c.desv != null && c.estado !== "ok" && real != null ? `<small class="dm-desv">${c.desv > 0 ? "+" : "−"}${durTxt(c.desv)}</small>` : "";
    return `<td class="dm-c dm-${c.estado}" title="${esc(c.txt)}"><span class="dm-ico">${estadoIco[c.estado]}</span> ${horas || esc(c.corto || c.txt)} ${desv}</td>`;
  }

  function vacio(cont) {
    cont.innerHTML = `<div class="empty-state"><div class="empty-state-ico">📥</div><h3>Aún no hay datos de modulación</h3><p>Cargue el Excel <b>«DB Modulación»</b> (hoja «Registro Eventos») en Datos de entrada para revisar si las paradas y arranques de lavadora, paster y agua siguieron las reglas.</p><button class="btn primary" data-goto="view-datos">Ir a «Datos de entrada»</button></div>`;
  }

  function render() {
    const cont = $("modulacionPanel");
    if (!cont) return;
    recuperar();
    if (!DB) return vacio(cont);
    const meses = [...new Set(DB.eventos.map((e) => mesDe(e.dia)))].sort();
    const desde = DB.eventos[0].dia;
    const hasta = DB.eventos[DB.eventos.length - 1].dia;
    cont.innerHTML = `
      <div class="panel">
        <div class="panel-head"><h3>Modulación · paradas y arranques</h3><span class="sub">«${esc(DB.archivo)}» · ${DB.eventos.length.toLocaleString("es-CO")} eventos del ${esc(fechaTxt(desde))} al ${esc(fechaTxt(hasta))}</span></div>
        <div class="panel-body">
          <nav class="srv-tabs" role="tablist">${VISTAS.map(([k, t]) => `<button role="tab" class="srv-tab ${S.vista === k ? "on" : ""}" data-dm-vista="${k}">${t}</button>`).join("")}</nav>
          <div id="dmCuerpo"></div>
        </div>
      </div>`;
    const cuerpo = $("dmCuerpo");
    try {
      ({ cumplimiento: vCumplimiento, diario: vDiario, semanal: vSemanal, causas: vCausas }[S.vista] || vCumplimiento)(cuerpo, meses);
    } catch (e) {
      console.error(e);
      cuerpo.innerHTML = `<p class="muted">No se pudo pintar esta vista: ${esc(e.message)}</p>`;
    }
  }

  function bloqueReglas(tol) {
    return `<div class="gantt-intro dm-reglas">
      <b>Reglas, con respecto a la hora de la llenadora de la línea</b>
      <div class="dm-reglas-grid">
        <table class="acu-tabla"><thead><tr><th></th><th>Parada</th><th>Arranque</th></tr></thead><tbody>
          <tr><td>Lavadora</td><td>1 h antes</td><td>3 h antes</td></tr>
          <tr><td>Paster</td><td>1 h después</td><td>1 h antes</td></tr>
          <tr><td>Agua</td><td>a la misma hora</td><td>a la misma hora</td></tr>
        </tbody></table>
        <div>
          <p>Cada hora del Excel se compara con la de la regla. Cumple si la diferencia es de <b>${tol} min</b> o menos.</p>
          <label class="dm-tol">Tolerancia <input type="number" class="acu-pond" id="dmTol" min="0" max="180" step="5" value="${tol}"> min</label>
          <p class="acu-nota">El Excel no trae la hora del agua: se toma la «Desviación consumo agua»; 0 m³ = el agua se cortó o abrió con la llenadora. L9 no tiene lavadora. Las ventanas de mantenimiento no tienen regla: se listan con su consumo.</p>
        </div>
      </div>
      <div class="dm-ley"><span class="dm-ok">✓ Cumple</span><span class="dm-mas">✗ Fuera de regla, gastando servicio (abrió antes o cerró después)</span><span class="dm-menos">! Fuera de regla del otro lado (abrió tarde o cerró antes)</span><span class="dm-sin">· Sin dato</span></div>
    </div>`;
  }

  function vCumplimiento(cuerpo, meses) {
    const tol = cfg().tol;
    if (S.mes !== "todo" && !meses.includes(S.mes)) S.mes = meses[meses.length - 1];
    const enPeriodo = DB.eventos.filter((e) => S.mes === "todo" || mesDe(e.dia) === S.mes);
    const filtrados = enPeriodo.filter(
      (e) => (S.linea === "todas" || e.linea === S.linea) && (S.evento === "todos" || (S.evento === "otros" ? !REGLAS[e.evento] : e.evento === S.evento)),
    );
    const R = resumen(filtrados, tol);
    const dias = [...new Set(enPeriodo.map((e) => e.dia))];
    const diasMes = S.mes === "todo" ? Object.keys(DB.envasado) : Object.keys(DB.envasado).filter((d) => mesDe(d) === S.mes);
    const hlPer = hlDe(diasMes);
    const kpi = (n, l, cls, t) => `<div class="kpi ${cls || ""}" ${t ? `title="${esc(t)}"` : ""}><div class="n">${n}</div><div class="l">${l}</div></div>`;
    const cls = (a, b) => (!b ? "" : a / b >= 0.9 ? "ok" : a / b >= 0.6 ? "warn" : "danger");
    const porLinea = LINEAS.map((l) => [l, resumen(filtrados.filter((e) => e.linea === l), tol)]).filter(([, r]) => r.n);
    const fr = (a) => (a[1] ? `${a[0]} de ${a[1]} <small>(${pct(a[0], a[1])})</small>` : "—");
    const filaL = (nombre, r, tot) =>
      `<tr class="${tot ? "dm-total" : ""}"><td class="ie-lin">${nombre}</td><td class="n">${r.n}</td><td class="n"><b>${pct(r.cumple, r.eval)}</b> <small>${r.cumple}/${r.eval}</small></td><td class="n">${fr(r.lav)}</td><td class="n">${fr(r.pas)}</td><td class="n">${fr(r.agua)}</td><td class="n">${nf(r.minFuera)}</td><td class="n">${nf(r.kg)}</td><td class="n">${nf(r.m3, 1)}</td></tr>`;
    const filas = filtrados
      .slice()
      .reverse()
      .map((e) => {
        const x = evaluar(e, tol);
        const est = !x.regla ? `<span class="dm-tag">Sin regla</span>` : x.cumple == null ? `<span class="dm-tag">Sin datos</span>` : x.cumple ? `<span class="dm-tag ok">Cumple</span>` : `<span class="dm-tag bad">No cumple</span>`;
        const mj = e.kg != null && DB.envasado[e.dia] ? mjHl(e.kg, DB.envasado[e.dia]) : null;
        return `<tr><td>${esc(fechaTxt(e.dia))}</td><td class="ie-lin">${esc(e.linea)}</td><td>${esc(e.evento)}</td><td>${esc(e.causa || "—")}</td><td class="n"><b>${hhmm(e.llen)}</b></td>${
          x.regla ? celdaComp(x.comps.lav, e.lav, x.comps.lav && x.comps.lav.meta) + celdaComp(x.comps.pas, e.pas, x.comps.pas && x.comps.pas.meta) + celdaComp(x.comps.agua) : `<td class="dm-c">${hhmm(e.lav)}</td><td class="dm-c">${hhmm(e.pas)}</td><td class="dm-c">${e.agua != null ? nf(e.agua, 2) + " m³" : "—"}</td>`
        }<td class="n">${nf(e.kg)}</td><td class="n">${mj != null ? nf(mj, 2) : "—"}</td><td>${est}</td></tr>`;
      })
      .join("");
    const rev = DB.revisar || [];
    const bloqueRevisar = rev.length
      ? `<details class="dm-revisar"><summary>⚠ ${rev.length} fila(s) para revisar en el Excel (hoja «Registro Eventos»)</summary><ul>${rev
          .map((x) => `<li><b>Fila ${x.fila}:</b> ${esc(x.txt)}</li>`)
          .join("")}</ul></details>`
      : "";
    cuerpo.innerHTML = `
      ${bloqueReglas(tol)}
      ${bloqueRevisar}
      <div class="pc-filtros">
        <div class="pc-fgrupo"><span class="pc-flab">Mes</span>${meses.map((m) => chip(S.mes === m, "data-dm-mes", m, nombreMes(m))).join("")}${chip(S.mes === "todo", "data-dm-mes", "todo", "Todo")}</div>
        <div class="pc-fgrupo"><span class="pc-flab">Línea</span>${chip(S.linea === "todas", "data-dm-lin", "todas", "Todas")}${LINEAS.map((l) => chip(S.linea === l, "data-dm-lin", l, l)).join("")}</div>
        <div class="pc-fgrupo"><span class="pc-flab">Evento</span>${chip(S.evento === "todos", "data-dm-ev", "todos", "Todos")}${chip(S.evento === "Parada", "data-dm-ev", "Parada", "Paradas")}${chip(S.evento === "Arranque", "data-dm-ev", "Arranque", "Arranques")}${chip(S.evento === "otros", "data-dm-ev", "otros", "Ventanas y otros")}</div>
      </div>
      <div class="kpis">
        ${kpi(pct(R.cumple, R.eval), `Eventos que cumplen todas las reglas (${R.cumple} de ${R.eval})`, cls(R.cumple, R.eval))}
        ${kpi(pct(R.lav[0], R.lav[1]), `Lavadora a tiempo (${R.lav[0]} de ${R.lav[1]})`, cls(R.lav[0], R.lav[1]))}
        ${kpi(pct(R.pas[0], R.pas[1]), `Paster a tiempo (${R.pas[0]} de ${R.pas[1]})`, cls(R.pas[0], R.pas[1]))}
        ${kpi(pct(R.agua[0], R.agua[1]), `Agua con la llenadora (${R.agua[0]} de ${R.agua[1]})`, cls(R.agua[0], R.agua[1]))}
        ${kpi(nf(R.minFuera), "Minutos fuera de regla (lavadora + paster, por encima de la tolerancia)")}
        ${kpi(nf(R.kg), "kg de vapor de más (Excel)", "", hlPer ? `${nf(mjHl(R.kg, hlPer), 2)} MJ/hL sobre ${nf(hlPer)} hL envasados en el periodo` : "")}
        ${kpi(nf(R.m3, 1), "m³ de agua de más (Excel)")}
      </div>
      ${R.n ? "" : `<p class="muted">No hay eventos con estos filtros.</p>`}
      ${porLinea.length ? `<div class="srv-card"><div class="srv-card-t">Por línea · ${S.mes === "todo" ? "todo el Excel" : esc(nombreMes(S.mes))}</div><div class="srv-tabla-wrap" style="max-height:none"><table class="srv-tabla dm-tabla"><thead><tr><th>Línea</th><th class="n">Eventos</th><th class="n">Cumplen</th><th class="n">Lavadora</th><th class="n">Paster</th><th class="n">Agua</th><th class="n">Min. fuera de regla</th><th class="n">Vapor de más (kg)</th><th class="n">Agua de más (m³)</th></tr></thead><tbody>${porLinea
        .map(([l, r]) => filaL(l, r))
        .join("")}${porLinea.length > 1 ? filaL("Planta", R, true) : ""}</tbody></table></div>${R.sinRegla ? `<p class="muted">${R.sinRegla} evento(s) sin regla (ventanas de mantenimiento u otros) cuentan en vapor y agua pero no en el cumplimiento.</p>` : ""}</div>` : ""}
      ${R.n ? `<div class="srv-card"><div class="srv-card-t">Evento por evento <small class="muted">(${dias.length} día(s) con eventos; el más reciente arriba; pase el mouse por una celda para ver el detalle)</small></div><div class="srv-tabla-wrap"><table class="srv-tabla dm-tabla"><thead><tr><th>Fecha</th><th>Línea</th><th>Evento</th><th>Causa</th><th class="n">Llenadora</th><th>Vapor lavadora</th><th>Vapor paster</th><th>Agua</th><th class="n">Vapor de más (kg)</th><th class="n">MJ/hL</th><th>Reglas</th></tr></thead><tbody>${filas}</tbody></table></div><p class="acu-nota">MJ/hL = vapor de más × ${nf(DB.factorVapor, 2)} MJ/kg ÷ hL envasados de la planta ese día (hoja «Envasado»), como en el Excel.</p></div>` : ""}`;
  }

  function tablaIndicadores(titulo, filas, clase) {
    return `<div class="srv-card"><div class="srv-card-t">${titulo}</div><div class="srv-tabla-wrap" style="max-height:none"><table class="srv-tabla dm-tabla ${clase || ""}">${filas}</table></div></div>`;
  }

  function vDiario(cuerpo) {
    const dias = [...new Set(DB.eventos.map((e) => e.dia))].sort();
    if (!dias.includes(S.dia)) S.dia = dias[dias.length - 1];
    const tol = cfg().tol;
    const evs = DB.eventos.filter((e) => e.dia === S.dia);
    const hl = Number(DB.envasado[S.dia]) || 0;
    const de = (l) => evs.filter((e) => e.linea === l);
    const sum = (l, k) => de(l).reduce((s, e) => s + (Number(e[k]) || 0), 0);
    const sumP = (k) => evs.reduce((s, e) => s + (Number(e[k]) || 0), 0);
    const col = (f, fp) => LINEAS.map((l) => `<td class="n">${f(l)}</td>`).join("") + `<td class="n"><b>${fp}</b></td>`;
    const lista = (l, f) => de(l).map(f).join(" / ") || "–";
    const reglas = (l) =>
      de(l)
        .map((e) => {
          const x = evaluar(e, tol);
          return !x.regla ? "sin regla" : x.cumple == null ? "sin datos" : x.cumple ? `<span class="dm-ok">✓ cumple</span>` : `<span class="dm-mas">✗ ${["lav", "pas", "agua"].filter((k) => x.comps[k] && x.comps[k].estado !== "ok" && x.comps[k].estado !== "na" && x.comps[k].estado !== "sin").map((k) => COMP[k].toLowerCase()).join(", ")}</span>`;
        })
        .join(" / ") || "–";
    const ix = dias.indexOf(S.dia);
    cuerpo.innerHTML = `
      <div class="pc-filtros"><div class="pc-fgrupo"><span class="pc-flab">Día</span>
        <button class="pc-chip" data-dm-dia="${esc(dias[ix - 1] || "")}" ${ix > 0 ? "" : "disabled"}>‹</button>
        <select id="dmDia" class="dm-sel">${dias.slice().reverse().map((d) => `<option value="${d}" ${d === S.dia ? "selected" : ""}>${esc(fechaTxt(d))}</option>`).join("")}</select>
        <button class="pc-chip" data-dm-dia="${esc(dias[ix + 1] || "")}" ${ix < dias.length - 1 ? "" : "disabled"}>›</button>
      </div></div>
      ${tablaIndicadores(
        `Reporte de modulación · ${esc(fechaTxt(S.dia))} · ${nf(hl)} hL envasados en la planta · ${evs.length} evento(s)`,
        `<thead><tr><th>Indicador</th>${LINEAS.map((l) => `<th class="n">${l}</th>`).join("")}<th class="n">Planta</th></tr></thead><tbody>
        <tr class="dm-sec"><td colspan="6">Evento</td></tr>
        <tr><td>Tipo de evento</td>${col((l) => lista(l, (e) => esc(e.evento)) || "Sin evento", `${evs.length} evento(s)`)}</tr>
        <tr><td>Causa</td>${col((l) => lista(l, (e) => esc(e.causa || "—")), "–")}</tr>
        <tr><td>Hora llenadora</td>${col((l) => lista(l, (e) => hhmm(e.llen)), "–")}</tr>
        <tr><td>Hora vapor lavadora</td>${col((l) => lista(l, (e) => hhmm(e.lav)), "–")}</tr>
        <tr><td>Hora vapor paster</td>${col((l) => lista(l, (e) => hhmm(e.pas)), "–")}</tr>
        <tr><td>Reglas</td>${col(reglas, "–")}</tr>
        <tr class="dm-sec"><td colspan="6">Minutos de desviación (Excel)</td></tr>
        <tr><td>Sobreconsumo vapor lavadora (min)</td>${col((l) => nf(sum(l, "minLav")), nf(sumP("minLav")))}</tr>
        <tr><td>Sobreconsumo vapor paster (min)</td>${col((l) => nf(sum(l, "minPas")), nf(sumP("minPas")))}</tr>
        <tr class="dm-sec"><td colspan="6">Consumos de desviación</td></tr>
        <tr><td>Vapor lavadora (kg)</td>${col((l) => nf(sum(l, "kgLav")), nf(sumP("kgLav")))}</tr>
        <tr><td>Vapor paster (kg)</td>${col((l) => nf(sum(l, "kgPas")), nf(sumP("kgPas")))}</tr>
        <tr><td>Vapor total (kg)</td>${col((l) => nf(sum(l, "kg")), nf(sumP("kg")))}</tr>
        <tr><td>Agua (m³)</td>${col((l) => nf(sum(l, "agua"), 2), nf(sumP("agua"), 2))}</tr>
        <tr class="dm-sec"><td colspan="6">Indicador de desviación</td></tr>
        <tr><td>MJ/hL impacto térmico</td>${col((l) => nf(mjHl(sum(l, "kg"), hl), 3), nf(mjHl(sumP("kg"), hl), 3))}</tr>
        <tr><td>hL/hL impacto agua</td>${col((l) => nf(hlHlExcel(sum(l, "agua"), hl), 4), nf(hlHlExcel(sumP("agua"), hl), 4))}</tr>
        </tbody>`,
        "dm-diario",
      )}
      <p class="acu-nota">Indicador = consumo × factor (${nf(DB.factorVapor, 2)} MJ/kg de vapor; ${nf(DB.factorAgua)} para el agua, hoja «Parámetros») ÷ hL envasados de la planta del día.</p>`;
  }

  function vSemanal(cuerpo) {
    const semanas = [...new Set(DB.eventos.map((e) => semanaIso(e.dia)))].sort();
    if (!semanas.includes(S.semana)) S.semana = semanas[semanas.length - 1];
    const ej = DB.eventos.find((e) => semanaIso(e.dia) === S.semana);
    const lun = lunesDe(ej.dia);
    const dias = [0, 1, 2, 3, 4, 5, 6].map((i) => masDias(lun, i));
    const tol = cfg().tol;
    const evs = DB.eventos.filter((e) => dias.includes(e.dia));
    const hlD = (d) => Number(DB.envasado[d]) || 0;
    const hlSem = hlDe(dias);
    const cel = (dia, l, f) => f(evs.filter((e) => (!dia || e.dia === dia) && (!l || e.linea === l)), dia ? hlD(dia) : hlSem);
    const bloque = (titulo, f, fmt) =>
      `<tr class="dm-sec"><td colspan="9">${titulo}</td></tr>` +
      LINEAS.concat([null])
        .map((l) => `<tr class="${l ? "" : "dm-total"}"><td>${l || "Planta"}</td>${dias.map((d) => `<td class="n">${fmt(cel(d, l, f))}</td>`).join("")}<td class="n"><b>${fmt(cel(null, l, f))}</b></td></tr>`)
        .join("");
    const sumK = (k) => (lista) => lista.reduce((s, e) => s + (Number(e[k]) || 0), 0);
    const cumple = (lista) => {
      const r = resumen(lista, tol);
      return r.eval ? `${r.cumple}/${r.eval}` : lista.length ? "s/r" : "";
    };
    const n = semanas.indexOf(S.semana);
    cuerpo.innerHTML = `
      <div class="pc-filtros"><div class="pc-fgrupo"><span class="pc-flab">Semana</span>
        <button class="pc-chip" data-dm-sem="${esc(semanas[n - 1] || "")}" ${n > 0 ? "" : "disabled"}>‹</button>
        <select id="dmSem" class="dm-sel">${semanas.slice().reverse().map((s) => `<option value="${s}" ${s === S.semana ? "selected" : ""}>Semana ${Number(s.slice(6))} de ${s.slice(0, 4)}</option>`).join("")}</select>
        <button class="pc-chip" data-dm-sem="${esc(semanas[n + 1] || "")}" ${n < semanas.length - 1 ? "" : "disabled"}>›</button>
      </div></div>
      ${tablaIndicadores(
        `Semana ${Number(S.semana.slice(6))} · del ${esc(fechaTxt(dias[0]))} al ${esc(fechaTxt(dias[6]))} · ${nf(hlSem)} hL envasados · ${evs.length} evento(s)`,
        `<thead><tr><th>Indicador / línea</th>${dias.map((d) => `<th class="n">${esc(fechaTxt(d).slice(0, 9))}</th>`).join("")}<th class="n">Semana</th></tr></thead><tbody>
        <tr><td>hL envasados planta</td>${dias.map((d) => `<td class="n">${nf(hlD(d))}</td>`).join("")}<td class="n"><b>${nf(hlSem)}</b></td></tr>
        ${bloque("Cumplen las reglas (eventos que cumplen / evaluados)", cumple, (x) => x || "")}
        ${bloque("Impacto térmico (MJ/hL)", (lista, hl) => mjHl(sumK("kg")(lista), hl), (x) => (x ? nf(x, 3) : "0"))}
        ${bloque("Impacto agua (hL/hL)", (lista, hl) => hlHlExcel(sumK("agua")(lista), hl), (x) => (x ? nf(x, 4) : "0"))}
        ${bloque("Vapor de más (kg)", sumK("kg"), (x) => nf(x))}
        ${bloque("Agua de más (m³)", sumK("agua"), (x) => nf(x, 2))}
        ${bloque("N.º de eventos", (lista) => lista.length, (x) => nf(x))}
        </tbody>`,
      )}
      <p class="acu-nota">Semana ISO, de lunes a domingo. «s/r»: hubo eventos sin regla (ventanas de mantenimiento). El indicador de la semana divide el consumo de la semana entre los hL de toda la semana.</p>`;
  }

  function vCausas(cuerpo, meses) {
    if (S.mesCausa !== "todo" && !meses.includes(S.mesCausa)) S.mesCausa = meses[meses.length - 1];
    const tol = cfg().tol;
    const evs = DB.eventos.filter((e) => S.mesCausa === "todo" || mesDe(e.dia) === S.mesCausa);
    const diasMes = S.mesCausa === "todo" ? Object.keys(DB.envasado) : Object.keys(DB.envasado).filter((d) => mesDe(d) === S.mesCausa);
    const hl = hlDe(diasMes);
    const causas = [...new Set(evs.map((e) => e.causa || "Sin causa asignada"))].sort((a, b) => (a === "Sin causa asignada") - (b === "Sin causa asignada") || a.localeCompare(b));
    const fila = (nombre, lista, tot) => {
      const r = resumen(lista, tol);
      const kg = lista.reduce((s, e) => s + (Number(e.kg) || 0), 0);
      const m3 = lista.reduce((s, e) => s + (Number(e.agua) || 0), 0);
      const n = (ev) => lista.filter((e) => e.evento === ev).length;
      return `<tr class="${tot ? "dm-total" : ""}"><td>${esc(nombre)}</td><td class="n">${lista.length}</td><td class="n">${n("Parada")}</td><td class="n">${n("Arranque")}</td><td class="n">${lista.length - n("Parada") - n("Arranque")}</td><td class="n">${pct(r.cumple, r.eval)}</td><td class="n">${nf(kg)}</td><td class="n">${nf(m3, 1)}</td><td class="n">${nf(mjHl(kg, hl), 3)}</td><td class="n">${nf(hlHlExcel(m3, hl), 4)}</td></tr>`;
    };
    cuerpo.innerHTML = `
      <div class="pc-filtros"><div class="pc-fgrupo"><span class="pc-flab">Mes</span>${meses.map((m) => chip(S.mesCausa === m, "data-dm-mesc", m, nombreMes(m))).join("")}${chip(S.mesCausa === "todo", "data-dm-mesc", "todo", "Todo")}</div></div>
      ${tablaIndicadores(
        `Impacto por causa · ${S.mesCausa === "todo" ? "todo el Excel" : esc(nombreMes(S.mesCausa))} · ${nf(hl)} hL envasados en el periodo`,
        `<thead><tr><th>Causa</th><th class="n">Eventos</th><th class="n">Paradas</th><th class="n">Arranques</th><th class="n">Ventanas / otros</th><th class="n">Cumplen reglas</th><th class="n">Vapor de más (kg)</th><th class="n">Agua de más (m³)</th><th class="n">MJ/hL</th><th class="n">hL/hL agua</th></tr></thead><tbody>${causas
          .map((c) => fila(c, evs.filter((e) => (e.causa || "Sin causa asignada") === c)))
          .join("")}${causas.length > 1 ? fila("Total", evs, true) : ""}</tbody>`,
      )}
      <p class="acu-nota">Los indicadores dividen entre los hL envasados de la planta en todo el periodo (hoja «Envasado»), como el «Dashboard Causas» del Excel. «Sin causa asignada» son las filas del Excel con la columna Causa vacía.</p>`;
  }

  /* ------------------------------------------------------------ eventos de la vista */
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-dm-vista],[data-dm-mes],[data-dm-lin],[data-dm-ev],[data-dm-dia],[data-dm-sem],[data-dm-mesc]");
    if (!b || !b.closest("#modulacionPanel") || b.disabled) return;
    const d = b.dataset;
    if (d.dmVista) S.vista = d.dmVista;
    if (d.dmMes) S.mes = d.dmMes;
    if (d.dmLin) S.linea = d.dmLin;
    if (d.dmEv) S.evento = d.dmEv;
    if (d.dmDia) S.dia = d.dmDia;
    if (d.dmSem) S.semana = d.dmSem;
    if (d.dmMesc) S.mesCausa = d.dmMesc;
    // Cada pestaña es también una entrada del menú: se navega a ella.
    if (d.dmVista && window.FerIANav) return FerIANav.go("view-mod-" + d.dmVista);
    render();
  });
  document.addEventListener("change", (ev) => {
    const t = ev.target;
    if (!t.closest || !t.closest("#modulacionPanel")) return;
    if (t.id === "dmDia") S.dia = t.value;
    else if (t.id === "dmSem") S.semana = t.value;
    else if (t.id === "dmTol") {
      const c = cfg();
      c.tol = Math.max(0, Math.min(180, Number(t.value) || 0));
      try {
        localStorage.setItem(LS_CFG, JSON.stringify(c));
      } catch (_) {}
    } else return;
    render();
  });

  function pintarTodo() {
    try {
      render();
    } catch (e) {
      console.error(e);
    }
    if (window.DatosEntrada && DatosEntrada.render) DatosEntrada.render();
  }

  window.ModulacionDB = {
    cargarArchivo,
    render,
    abrir(vista) {
      if (vista) S.vista = vista;
      render();
    },
    info() {
      recuperar();
      if (!DB) return { ok: false, msg };
      return {
        ok: true,
        msg,
        archivo: DB.archivo,
        cargado: DB.cargado,
        eventos: DB.eventos.length,
        desde: DB.eventos[0].dia,
        hasta: DB.eventos[DB.eventos.length - 1].dia,
        desdeTxt: fechaTxt(DB.eventos[0].dia),
        hastaTxt: fechaTxt(DB.eventos[DB.eventos.length - 1].dia),
      };
    },
    // Para pruebas y para otros módulos.
    _evaluar: (e) => evaluar(e, cfg().tol),
    _leerLibro: leerLibro,
  };
  // Si el paquete de la semana trae otro DB Modulación, se vuelve a leer.
  window.addEventListener("storage", (e) => {
    if (e.key === LS) DB = null;
  });
})();
