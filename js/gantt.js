/* =========================================================================
   GANTT — lineas de envasado, cocina y filtracion
   ========================================================================= */
/* =========================================================================
   6.5) GANTT — línea de tiempo de las líneas de envasado (TREN-5/7/8/9)
   ========================================================================= */
const GANTT_PX_PER_HOUR = 16;
// Escala horizontal de la filtración. Las hileras tienen la misma ALTURA que
// las del Gantt de envasado, pero el ancho por hora se ajusta en cada render
// para que hasta la banda más corta se pueda leer: los tramos de filtración
// duran 1-3 h y a 16 px/h quedarían en 20-50 px, ilegibles. Lo fija
// renderGanttFiltracion (ver anchoBandaMinimo).
let FIL_PX_PER_HOUR = GANTT_PX_PER_HOUR;
// Relleno horizontal de la banda (padding + un pelo de holgura).
const FIL_BANDA_PADDING = 18;

// Ancho en píxeles que ocupa un texto con una fuente dada. Se usa para que la
// banda mida lo MÍNIMO que deja leer sus letras, en vez de un ancho fijo a ojo.
function medirTextoPx(txt, font) {
  if (!txt) return 0;
  const c =
    medirTextoPx._canvas ||
    (medirTextoPx._canvas = document.createElement("canvas"));
  const ctx = c.getContext("2d");
  ctx.font = font;
  return ctx.measureText(String(txt)).width;
}
// Mismas fuentes que .block.fil-block b / span en la hoja de estilos.
const FIL_FUENTE_MARCA = '700 12px system-ui, -apple-system, sans-serif';
const FIL_FUENTE_MOSTO = '10px ui-monospace, SFMono-Regular, Menlo, monospace';

// Ancho mínimo que necesita la banda de un tramo para que se lea su texto.
// `detalle` es opcional: los hL, el flujo y la duración solo se pintan si el
// tramo da para ello, así la escala la fija lo esencial (marca y mosto) y las
// bandas no se alargan de más.
function anchoMinimoBanda(marca, mostoNombre, detalle) {
  return (
    Math.max(
      medirTextoPx(marca, FIL_FUENTE_MARCA),
      medirTextoPx(mostoNombre, FIL_FUENTE_MOSTO),
      medirTextoPx(detalle || "", FIL_FUENTE_MOSTO),
    ) + FIL_BANDA_PADDING
  );
}
const TRAIN_EVENT_COLORS = {
  changeover: "#6f63e6",
  idle: "#3226e8",
  other: "#6f63e6",
};

/* Colores del Gantt de ENVASADO por familia/SKU, independientes del color del mosto.
   El orden importa: las coincidencias específicas deben ir antes de las genéricas. */
const PACKAGING_COLOR_RULES = [
  { test: /costeñita|costenita|cost175|3617/i, bg: "#7EAD50", fg: "#000000" },
  { test: /aguila light.*330|a light.*22613|22613/i, bg: "#95DDD2", fg: "#000000" },
  { test: /aguila lig.*1000|9482/i, bg: "#57B9E9", fg: "#000000" },
  { test: /aguila.*1000|ag 9494|9494/i, bg: "#FFF536", fg: "#000000" },
  { test: /aguila rn.*330|3128/i, bg: "#FFF536", fg: "#000000" },
  { test: /poker.*1000|9480/i, bg: "#B22D32", fg: "#000000" },
  { test: /poker.*330|2512/i, bg: "#B22D32", fg: "#000000" },
  { test: /pilsen.*1000|9484/i, bg: "#F2382E", fg: "#000000" },
  { test: /pilsen.*330|2634/i, bg: "#F2382E", fg: "#000000" },
  // Pony GO y Pony HG son productos distintos en BBT: color distinto. La regla
  // de GO va primero y cubre tanto la etiqueta "Pony GO" como el SKU completo
  // ("PONY MALTA GO LESS SUGAR PET 2000CC X6").
  { test: /pony.*\bgo\b|\bpmg\b/i, bg: "#C77CA0", fg: "#000000" },
  { test: /pony.*330|2222/i, bg: "#E2A1B8", fg: "#000000" },
  { test: /pony.*2000|21703/i, bg: "#E2A1B8", fg: "#000000" },
  { test: /pony.*200.*30|3810|23211/i, bg: "#E2A1B8", fg: "#000000" },
  { test: /pony.*1[.,]?5|21959|2224/i, bg: "#E2A1B8", fg: "#000000" },
  { test: /pony.*1000|7078/i, bg: "#E2A1B8", fg: "#000000" },
  { test: /pony/i, bg: "#E2A1B8", fg: "#000000" },
  { test: /aguila light|light/i, bg: "#95DDD2", fg: "#000000" },
  { test: /aguila/i, bg: "#FFF536", fg: "#000000" },
  { test: /poker/i, bg: "#B22D32", fg: "#000000" },
  { test: /pilsen/i, bg: "#F2382E", fg: "#000000" },
];
function colorForPackagingEvent(ev) {
  const key = `${ev && ev.codigo ? ev.codigo : ""} ${ev && ev.name ? ev.name : ""}`;
  const rule = PACKAGING_COLOR_RULES.find((r) => r.test.test(key));
  if (rule) return rule;
  const mostoId = matchMosto(ev && ev.name, MOSTO_CATALOG);
  return { bg: mostoId ? colorForMosto(mostoId) : "#C9C9C9", fg: "#000000" };
}
// Cursor de tiempo compartido entre el Gantt de envasado y el de filtración,
// para analizar ambos en el mismo instante. Cada Gantt guarda su rangeStart
// (ms) en el dataset de su contenedor; ganttLinkCursor(ms) coloca la línea
// vertical en los dos a la vez (ms = null la oculta).
let FIL_CURSOR_READOUT = null; // (ms) => string · lo fija renderGanttFiltracion
// Si la marca queda fuera de la parte visible del Gantt, se desplaza el scroll
// para traerla a la vista: si no, la línea existe pero no se ve y parece que el
// enlace entre los dos Gantt no funciona.
function ganttAsegurarVisible(scroller, x, margen) {
  if (!scroller) return;
  const m = margen == null ? 80 : margen;
  const izq = scroller.scrollLeft;
  const der = izq + scroller.clientWidth;
  if (x < izq + m) scroller.scrollLeft = Math.max(0, x - m);
  else if (x > der - m) scroller.scrollLeft = x - scroller.clientWidth + m;
}

function ganttLinkCursor(ms) {
  const envC = document.getElementById("ganttContainer");
  const envWrap = document.getElementById("ganttWrap");
  const envScroll = document.getElementById("ganttScroll");
  const envLine = envWrap && envWrap.querySelector(".gantt-xcursor");
  if (envWrap && envLine) {
    const rs = envC && Number(envC.dataset.rangeStart);
    if (ms == null || !rs) {
      envLine.hidden = true;
    } else {
      const x = 96 + ((ms - rs) / 3600000) * GANTT_PX_PER_HOUR;
      if (x >= 96 && x <= envWrap.offsetWidth) {
        envLine.hidden = false;
        envLine.style.left = x + "px";
        ganttAsegurarVisible(envScroll, x);
      } else {
        envLine.hidden = true;
      }
    }
  }
  const filC = document.getElementById("ganttFiltracionContainer");
  const filScroll = document.getElementById("ganttFiltracionScroll");
  // Hay una hilera por filtro, cada una con su línea: se mueven todas a la vez.
  const filLines = filC ? [...filC.querySelectorAll(".fil-cursor")] : [];
  const filTrack = filC && filC.querySelector(".lane-track");
  if (filLines.length && filTrack) {
    const rs = Number(filC.dataset.rangeStart);
    const w = parseFloat(filTrack.style.width) || 0;
    if (ms == null || !rs) {
      filLines.forEach((l) => (l.hidden = true));
    } else {
      const x = ((ms - rs) / 3600000) * FIL_PX_PER_HOUR;
      if (x >= 0 && x <= w) {
        filLines.forEach((l) => {
          l.hidden = false;
          l.style.left = x + "px";
        });
        ganttAsegurarVisible(filScroll, x);
      } else {
        filLines.forEach((l) => (l.hidden = true));
      }
    }
  }
}

// Medianoche del día al que pertenece un instante, en la hora de planta.
// Todos los Gantt anclan su eje aquí: la línea de tiempo es el CALENDARIO REAL
// —días, semanas y meses del mundo, que empiezan a medianoche— y cada barra se
// dibuja en el punto que le corresponde por su hora real.
// Antes cada eje arrancaba en el instante del primer evento (p. ej. las 22:00),
// así que la "semana" empezaba a esa hora: la celda rotulada "Lun 07/09" iba en
// realidad del 07/09 22:00 al 08/09 22:00 y cualquier instante de la mañana del
// 8 aparecía bajo el rótulo del 7. La hora a la que arranca la producción no
// define el calendario; se marca sobre él.
function medianochePlanta(ms) {
  const d = new Date(ms);
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
  );
}

/* Sección «T-» del menú: un solo Gantt de envasado y, debajo de los trenes,
   distintas filas según la entrada elegida:
     plan        → fila de Cocinas (Gantt de envasado y cocinas)
     modulacion  → paradas y arranques de lavadora, agua y paster
     utilidades  → calderas, aire comprimido y setpoints de vapor y aire
   Solo cambia lo que se dibuja; los cálculos son los mismos. */
let GANTT_MODO = "plan";
function ganttCambiarModo(m) {
  if (!["plan", "modulacion", "utilidades"].includes(m)) return;
  const cambio = GANTT_MODO !== m;
  GANTT_MODO = m;
  pintarIntroGantt();
  const spViejo = m === "utilidades" && typeof spNecesitaRedibujar === "function" && spNecesitaRedibujar();
  if (cambio || spViejo) {
    const sc = document.getElementById("ganttScroll");
    const x = sc ? sc.scrollLeft : 0;
    redibujarGanttEnvasado();
    const sc2 = document.getElementById("ganttScroll");
    if (sc2) sc2.scrollLeft = x;
  }
}

// Texto corto, en palabras de planta, arriba de cada versión del Gantt.
function pintarIntroGantt() {
  const tit = document.getElementById("ganttTitulo");
  const cont = document.getElementById("ganttIntro");
  if (!cont) return;
  const m = GANTT_MODO;
  const hora = (min) => {
    const h = Math.abs(min) / 60;
    const t = Number.isInteger(h) ? `${h} h` : `${Math.round(Math.abs(min))} min`;
    return min === 0 ? "a la misma hora" : min < 0 ? `${t} antes` : `${t} después`;
  };
  // Mismo aviso que en Inicio y Datos de entrada: semanas leídas en otras
  // fechas, días sin envasado y archivos de semanas distintas.
  const avisoFechas = typeof htmlAvisosFechas === "function" ? htmlAvisosFechas(true) : "";
  if (m === "plan") {
    if (tit) tit.textContent = "Gantt de envasado y cocinas";
    cont.innerHTML = `${avisoFechas}<div class="gantt-intro">
      <p><b>Cómo leerlo.</b> El tiempo corre de izquierda a derecha, un <b>día de producción</b> por columna: de las 22:00 del día anterior a las 22:00, como en el instructivo (el lunes arranca el domingo a las 22:00 con el turno T1). Cada fila <b>TREN</b> es una línea de envasado.</p>
      <ul>
        <li><b>Bloques de color:</b> lo que se envasa (un color por marca), con los hL y la duración.</li>
        <li><b>Rayado gris:</b> un cambio (DPA): de líquido, de empaque, esterilización o mantenimiento programado.</li>
        <li><b>Azul oscuro:</b> la línea parada sin programación (NST).</li>
        <li><b>Fila COCINAS:</b> la línea dorada es el tiempo en que la cocina está cocinando según ${fuenteCocinasGantt().tipo === "real" ? "el <b>Programa de cocinas</b> que se subió en Datos de entrada" : "el plan de cocinas que proyecta T-minus (todavía no se ha subido el Programa de cocinas)"}; los espacios en blanco son paradas de cocina de ${GANTT_COC_PARADA_H} h o más.</li>
      </ul>
      <p class="gantt-intro-pie">Pase el mouse por cualquier bloque para ver fechas, hL y cocimientos. <button class="ini-link" data-goto="view-gantt-cocina">Ver cada cocimiento en el Gantt de cocina <span aria-hidden="true">→</span></button></p>
    </div>`;
  } else if (m === "modulacion") {
    const c = typeof modlConfig === "function" ? modlConfig() : { umbralMin: 120, arranque: { lavadora: -180, agua: 0, paster: 60 }, parada: { lavadora: -60, agua: 0, paster: 60 } };
    if (tit) tit.textContent = "Eventos de modulación";
    cont.innerHTML = `<div class="gantt-intro">
      <p><b>Qué es.</b> Cuando una línea de envasado va a estar detenida <b>${Math.round(c.umbralMin / 60 * 10) / 10} h o más</b> (mantenimiento programado o sin programación), Utilities puede apagar la <span class="modl-c-lav">lavadora</span>, el <span class="modl-c-agua">agua</span> y el <span class="modl-c-paster">paster</span> de esa línea para ahorrar energía, y prenderlos a tiempo para que la línea arranque sin esperar.</p>
      <ul>
        <li><b>Cómo leerlo:</b> debajo de los trenes hay una fila por línea. El bloque rosado rayado es la parada; <b>▼</b> marca cuándo apagar cada equipo y <b>▲</b> cuándo prenderlo, con el color del equipo.</li>
        <li><b>Para parar</b> (P = hora en que para la llenadora): lavadora ${hora(c.parada.lavadora)}, agua ${hora(c.parada.agua)}, paster ${hora(c.parada.paster)}.</li>
        <li><b>Para arrancar</b> (A = hora en que arranca la llenadora): lavadora ${hora(c.arranque.lavadora)}, agua ${hora(c.arranque.agua)}, paster ${hora(c.arranque.paster)}.</li>
        <li>Los cambios de líquido, de empaque y las esterilizaciones <b>no</b> son parada: la línea sigue trabajando.</li>
        <li><b>Cocinas:</b> la fila COCINAS muestra cuándo cocina el plan; los huecos en blanco son paradas de cocina de ${GANTT_COC_PARADA_H} h o más, listadas al final de la página.</li>
      </ul>
      <p class="gantt-intro-pie">Debajo del Gantt está la lista de eventos para el operador, con fecha, línea y duración; ahí también se ajustan los tiempos.</p>
    </div>`;
  } else {
    const op = typeof utilLeerOpciones === "function" ? utilLeerOpciones() : { calderaAlterna: "Caldera 2", elliot: "Elliot 1" };
    const ps = (typeof spConfig === "function" ? spConfig().psi : null) || {};
    const p = (v) => (v == null ? "sin requerimiento" : `${v} PSI`);
    if (tit) tit.textContent = "Utilidades: equipos y setpoints";
    cont.innerHTML = `<div class="gantt-intro">
      <p><b>Qué es.</b> Según cuántas líneas estén envasando al mismo tiempo y si la cocina está trabajando, Utilities debe tener prendidos ciertos <b>equipos</b> (calderas y compresores) y dejar el vapor y el aire a cierta <b>presión (setpoint)</b>. Debajo de los trenes se ve qué toca en cada momento.</p>
      <div class="gantt-intro-cols">
        <div><b>Calderas (vapor)</b><ul><li>Ninguna línea: sin caldera para envasado</li><li>1 línea: Caldera 5</li><li>2 o más: Caldera 5 + ${escapeHtml(op.calderaAlterna)}</li></ul></div>
        <div><b>Aire comprimido</b><ul><li>Ninguna línea: Aire + Compresor E110</li><li>1 línea: Sierra</li><li>2 líneas: ${escapeHtml(op.elliot)} + Centac</li><li>3 o 4 líneas: ${escapeHtml(op.elliot)} + Sierra</li></ul></div>
        <div><b>Setpoint de vapor</b><ul><li>Línea 8 envasando: ${p(ps.vaporL8)}</li><li>Otra línea, sin la 8: ${p(ps.vaporOtras)}</li><li>Solo la cocina trabajando: ${p(ps.vaporSoloCocinas)}</li><li>Nada trabajando: ${p(ps.vaporNada)}</li></ul></div>
        <div><b>Setpoint de aire</b><ul><li>Con cocina trabajando: ${p(ps.aireCocinas)}</li><li>Sin cocina, con PET envasando: ${p(ps.aireSinCocinasPet)}</li><li>Sin cocina y sin PET: ${p(ps.aireSinCocinasSinPet)}</li></ul></div>
      </div>
      <p class="gantt-intro-pie">La fila COCINAS muestra cuándo cocina el plan y sus paradas (listadas al final de la página). «Envasando» = bloque de producción; los cambios (DPA) y los paros (NST) no cuentan. La caldera alterna y el Elliot se eligen debajo del Gantt; los PSI se ajustan en la tabla de setpoints.</p>
    </div>`;
  }
}

// Últimos argumentos con que se pintó el Gantt de envasado: permiten volver a
// pintarlo sin recalcular el plan (p. ej. al cargar el Excel de Cocinas, que
// cambia los setpoints de aire si se eligió el plan real).
let GANTT_ENV_ARGS = null;
function redibujarGanttEnvasado() {
  if (!GANTT_ENV_ARGS) return;
  const sc = document.getElementById("ganttScroll");
  const x = sc ? sc.scrollLeft : 0;
  renderGanttEnvasado(...GANTT_ENV_ARGS);
  const sc2 = document.getElementById("ganttScroll");
  if (sc2) sc2.scrollLeft = x;
}

function renderGanttEnvasado(mergedByTrain, weekStartRaw, weeks) {
  const container = document.getElementById("ganttContainer");
  if (!container) return;
  GANTT_ENV_ARGS = [mergedByTrain, weekStartRaw, weeks];
  pintarIntroGantt();
  const allBlocks = TRAINS.flatMap((t) =>
    (mergedByTrain[t] || []).map((b) => ({ ...b, train: t })),
  );
  if (!allBlocks.length) {
    container.innerHTML =
      '<p class="empty-note">Sin eventos de envasado esta semana.</p>';
    return;
  }
  const weekStart = new Date(
    Date.UTC(
      weekStartRaw.getUTCFullYear(),
      weekStartRaw.getUTCMonth(),
      weekStartRaw.getUTCDate(),
    ),
  );
  const lastEnd = allBlocks.reduce(
    (max, b) => (b.end.getTime() > max ? b.end.getTime() : max),
    allBlocks[0].end.getTime(),
  );
  const firstStart = allBlocks.reduce(
    (min, b) => (b.start.getTime() < min ? b.start.getTime() : min),
    allBlocks[0].start.getTime(),
  );
  // El eje va por DÍA DE PRODUCCIÓN, igual que el instructivo: el lunes 30
  // arranca el domingo 29 a las 22:00 (turno T1) y termina el lunes a las
  // 22:00. Así cada columna es un día del instructivo y la semana empieza
  // donde empieza en el Excel (antes se partía por medianoche y el primer día
  // salía casi vacío, como si el plan estuviera corrido un día).
  const DESF_PROD = 2 * 3600000;
  // Arranca en el primer día que trae algo. Suite 360 deja vacíos los días que
  // ya pasaron (el instructivo del sábado trae la semana desde el domingo):
  // esas columnas vacías parecían días sin producción.
  const primerDiaProd = medianochePlanta(firstStart + DESF_PROD);
  const diaSemana1 = medianochePlanta(weekStart.getTime());
  const notaDiasPasados =
    diaSemana1.getTime() < primerDiaProd.getTime()
      ? `<p class="gantt-nota-dias">Empieza el <b>${escapeHtml(fmtDate(primerDiaProd))}</b>: el instructivo no trae envasado del ${escapeHtml(fmtDate(diaSemana1))} al ${escapeHtml(fmtDate(addDays(primerDiaProd, -1)))} (Suite 360 deja vacíos los días que ya pasaron cuando se genera).</p>`
      : "";
  const rangeStart = new Date(primerDiaProd.getTime() - DESF_PROD);
  const totalHours = Math.max(
    24,
    Math.ceil((lastEnd - rangeStart.getTime()) / 3600000),
  );
  const totalDays = Math.ceil(totalHours / 24);
  const dayWidth = 24 * GANTT_PX_PER_HOUR;
  const totalWidth = totalDays * dayWidth;
  const labelWidth = 96;

  let dayHeaderHtml =
    '<div class="lane-label" style="background:var(--bg2); border-right:1px solid var(--line);"></div>';
  for (let d = 0; d < totalDays; d++) {
    const day = addDays(primerDiaProd, d);
    dayHeaderHtml += `<div class="day-cell" style="width:${dayWidth}px;" title="Día de producción: ${escapeHtml(fmtDate(addDays(primerDiaProd, d - 1)))} 22:00 → ${escapeHtml(fmtDate(day))} 22:00"><b>${fmtDate(day)}</b> <small class="day-cell-turno">22:00 → 22:00</small></div>`;
  }

  let dayLinesHtml = "";
  for (let d = 1; d < totalDays; d++) {
    dayLinesHtml += `<div class="day-line" style="left:${d * dayWidth}px;"></div>`;
  }

  // Marcador de semana: cuando el instructivo trae varias hojas "Semana N"
  // fusionadas en una sola línea de tiempo, se rotula el inicio de cada una.
  let weekHeaderHtml = "";
  if (Array.isArray(weeks) && weeks.length > 1) {
    let weekCellsHtml = "";
    weeks.forEach((w, i) => {
      if (!w || !w.start) return;
      const wStart = new Date(
        Date.UTC(w.start.getUTCFullYear(), w.start.getUTCMonth(), w.start.getUTCDate()) - DESF_PROD,
      );
      const nextStart = weeks[i + 1] && weeks[i + 1].start;
      const wEndExclusive = nextStart
        ? new Date(Date.UTC(nextStart.getUTCFullYear(), nextStart.getUTCMonth(), nextStart.getUTCDate()) - DESF_PROD)
        : addDays(wStart, 7);
      const left = Math.max(
        0,
        ((wStart.getTime() - rangeStart.getTime()) / 3600000) * GANTT_PX_PER_HOUR,
      );
      const right = Math.min(
        totalWidth,
        ((wEndExclusive.getTime() - rangeStart.getTime()) / 3600000) * GANTT_PX_PER_HOUR,
      );
      const width = right - left;
      if (width <= 0) return;
      weekCellsHtml += `<div class="week-cell" style="left:${left}px; width:${width}px;"><b>${escapeHtml(w.label || "Semana " + (i + 1))}</b><span>${fmtDate(w.start)}</span></div>`;
    });
    weekHeaderHtml = `
      <div class="week-header">
        <div class="lane-label" style="background:var(--bg2); border-right:1px solid var(--line);"></div>
        <div class="week-track" style="width:${totalWidth}px;">${weekCellsHtml}</div>
      </div>`;
  }

  const laneRowsHtml = TRAINS.map((t) => {
    const blocks = mergedByTrain[t] || [];
    let blocksHtml = "";
    blocks.forEach((b) => {
      const left =
        ((b.start.getTime() - rangeStart.getTime()) / 3600000) *
        GANTT_PX_PER_HOUR;
      const width = Math.max(
        5,
        ((b.end.getTime() - b.start.getTime()) / 3600000) * GANTT_PX_PER_HOUR,
      );
      const dur = fmtDuration(b.end - b.start);
      const vel = Number(b.velocidad) || 0;
      const efi = Number(b.eficiencia) || 0;
      const velTxt =
        b.type === "production" && vel > 0
          ? `${Math.round(vel).toLocaleString("es-CO")} hL/h` +
            (efi > 0 ? ` · ${Math.round(efi * 100)}% ef` : "")
          : "";
      const hlBloque = Number(b.hectolitros) || 0;
      const hlTxt =
        b.type === "production" && hlBloque > 0
          ? `${Math.round(hlBloque).toLocaleString("es-CO")} hL`
          : "";
      const titleAttr = escapeHtml(
        `${b.name || b.codigo || ""} · ${fmtDateTime(b.start)} → ${fmtDateTime(b.end)} (${dur})` +
          (hlTxt ? ` · ${hlTxt} a envasar` : "") +
          (b.hlDeCambio ? ` (incluye ${Math.round(b.hlDeCambio).toLocaleString("es-CO")} hL que el instructivo programa durante el cambio anterior)` : "") +
          (b.hlEnCambio ? ` · El instructivo programa ${Math.round(b.hlEnCambio).toLocaleString("es-CO")} hL durante este cambio; se suman a ${b.hlPasadoA || "el bloque siguiente"}` : "") +
          (velTxt
            ? ` · Velocidad ${Math.round(vel).toLocaleString("es-CO")} hL/h` +
              (efi > 0 ? ` · Eficiencia ${Math.round(efi * 100)}%` : "") +
              (efi > 0
                ? ` · Efectiva ${Math.round(vel * efi).toLocaleString("es-CO")} hL/h`
                : "")
            : ""),
      );
      if (b.type === "production") {
        const colors = colorForPackagingEvent(b);
        const showText = width >= 22;
        // Dentro del bloque de color: marca + hL a envasar (y duración/velocidad
        // si hay espacio).
        const detalle = [hlTxt, velTxt || dur].filter(Boolean).join(" · ");
        blocksHtml += `<div class="block" style="left:${left}px; width:${width}px; background:${colors.bg}; color:${colors.fg};" title="${titleAttr}">${showText ? `<b style="color:${colors.fg};">${escapeHtml(b.name || b.codigo || "")}</b><span style="color:${colors.fg};">${detalle}</span>` : ""}</div>`;
      } else if (b.type === "changeover") {
        blocksHtml += `<div class="block changeover" style="left:${left}px; width:${width}px;" title="${titleAttr}"><b>🧽</b></div>`;
      } else {
        const bg = TRAIN_EVENT_COLORS[b.type] || TRAIN_EVENT_COLORS.other;
        const showText = width >= 22;
        blocksHtml += `<div class="block" style="left:${left}px; width:${width}px; background:${bg};" title="${titleAttr}">${showText ? `<b>${escapeHtml(b.name || b.codigo || "")}</b><span>${dur}</span>` : ""}</div>`;
      }
    });
    return `
        <div class="gantt-row">
          <div class="lane-label">TREN-${t}</div>
          <div class="lane-track" style="width:${totalWidth}px;">
            <div class="day-lines" style="left:0; width:${totalWidth}px;">${dayLinesHtml}</div>
            ${blocksHtml}
          </div>
        </div>`;
  }).join("");

  // Fila de COCINAS debajo de los trenes: línea continua mientras el plan de
  // cocinas de T-minus tiene cocimientos y espacio en blanco en sus paradas.
  // Va en las tres vistas: en modulación y setpoints las paradas de cocinas
  // también cuentan (Utilities baja vapor y aire cuando la cocina para).
  const cocRowHtml = htmlFilaCocinasEnvasado(rangeStart, totalWidth, dayLinesHtml);

  // hL a envasar por marca (según los bloques de producción del instructivo).
  const envasarPorMarca = {};
  allBlocks.forEach((b) => {
    if (b.type !== "production") return;
    const hl = Number(b.hectolitros) || 0;
    if (hl <= 0) return;
    let etiqueta = null;
    if (typeof matchMosto === "function" && typeof MOSTO_CATALOG !== "undefined") {
      const mid = matchMosto(b.name || b.codigo || "", MOSTO_CATALOG);
      const m = mid && MOSTO_CATALOG.find((x) => x.id === mid);
      if (m) etiqueta = m.nombre;
    }
    etiqueta = etiqueta || b.name || b.codigo || "Sin marca";
    envasarPorMarca[etiqueta] = (envasarPorMarca[etiqueta] || 0) + hl;
  });
  const nfHL = (x) => Math.round(x).toLocaleString("es-CO");
  const totalEnvasarHL = Object.values(envasarPorMarca).reduce((a, v) => a + v, 0);
  // El hL a envasar de cada bloque va DENTRO de su barra de color (ver arriba);
  // aquí abajo solo queda el total de la semana.
  const envasarHtml =
    totalEnvasarHL > 0
      ? `<div class="item"><span class="sw" style="background:transparent;"></span><b>TOTAL a envasar ${nfHL(totalEnvasarHL)} hL</b></div>`
      : "";

  const legendItems =
    envasarHtml +
    [
      ["Costeñita", "#7EAD50"], ["Águila", "#FFF536"],
      ["Águila Light", "#95DDD2"], ["Águila Light 1000", "#57B9E9"],
      ["Poker", "#B22D32"], ["Pilsen", "#F2382E"], ["Pony Malta", "#E2A1B8"],
    ].map(([label, bg]) => `<div class="item"><span class="sw" style="background:${bg}"></span>${label}</div>`).join("") +
    `<div class="item"><span class="sw" style="background:repeating-linear-gradient(45deg,var(--changeover-c1),var(--changeover-c1) 3px,var(--changeover-c2) 3px,var(--changeover-c2) 6px);"></span>Cambio (DPA)</div>` +
    `<div class="item"><span class="sw" style="background:${TRAIN_EVENT_COLORS.idle};"></span>Paro (NST)</div>` +
    `<div class="item"><span class="sw" style="background:${TRAIN_EVENT_COLORS.other};"></span>Otro</div>` +
    (cocRowHtml ? `<div class="item"><span class="sw gantt-coc-sw"></span>Cocinas cocinando (${escapeHtml(fuenteCocinasGantt().corto)})</div><div class="item"><span class="sw" style="background:transparent;border:1px dashed var(--line);"></span>Cocinas paradas (${GANTT_COC_PARADA_H} h o más sin cocimientos)</div>` : "");

  // Filas de modulación (paradas y arranques de lavadora, agua y paster),
  // justo debajo de los trenes (js/modulacion.js).
  const modlRowsHtml =
    GANTT_MODO === "modulacion" && typeof htmlFilasModulacion === "function"
      ? htmlFilasModulacion(mergedByTrain, rangeStart, totalWidth, dayLinesHtml)
      : "";
  // Filas de Utilidades (calderas y aire) según las líneas funcionando.
  const utilRowsHtml =
    GANTT_MODO === "utilidades" && typeof htmlFilasUtilidades === "function"
      ? htmlFilasUtilidades(mergedByTrain, rangeStart, totalWidth, dayLinesHtml)
      : "";
  // Filas de setpoints de vapor y aire (js/setpoints.js), debajo de Utilidades.
  const spRowsHtml =
    GANTT_MODO === "utilidades" && typeof htmlFilasSetpoints === "function"
      ? htmlFilasSetpoints(mergedByTrain, rangeStart, totalWidth, dayLinesHtml)
      : "";

  container.innerHTML = `${notaDiasPasados}
    <div id="ganttScroll">
      <div id="ganttWrap" style="width:${labelWidth + totalWidth}px;">
        ${weekHeaderHtml}
        <div class="day-header" style="top:${weekHeaderHtml ? "24px" : "0"};">${dayHeaderHtml}</div>
        ${laneRowsHtml}
        ${cocRowHtml}
        ${modlRowsHtml}
        ${utilRowsHtml}
        ${spRowsHtml}
        <div class="gantt-xcursor" hidden></div>
      </div>
    </div>
    ${utilRowsHtml ? htmlControlesUtilidades() : ""}
    <div class="legend">${legendItems}${utilRowsHtml ? '<div class="legend-break"></div>' + htmlLeyendaUtilidades() : ""}${spRowsHtml ? '<div class="legend-break"></div>' + htmlLeyendaSetpoints() : ""}${modlRowsHtml ? '<div class="legend-break"></div>' + htmlLeyendaModulacion() : ""}</div>
    ${modlRowsHtml ? htmlPanelModulacion(mergedByTrain) : ""}
    ${spRowsHtml ? htmlPanelSetpoints(mergedByTrain) : ""}
    ${GANTT_MODO !== "plan" ? htmlParadasCocinas(GANTT_MODO) : ""}
  `;

  // Apartado Utilidades: al cambiar la caldera alterna o el Elliot se vuelve a
  // pintar este Gantt (sin recargar el Excel), conservando el scroll.
  const redibujarGantt = redibujarGanttEnvasado;
  if (utilRowsHtml) conectarControlesUtilidades(redibujarGantt);
  // Panel de setpoints: fuente de cocinas, PSI editables y filtros de la tabla.
  if (spRowsHtml) conectarPanelSetpoints(mergedByTrain, redibujarGantt);
  if (modlRowsHtml) conectarPanelModulacion(mergedByTrain, redibujarGantt);

  // Cursor de tiempo enlazado con el Gantt de filtración.
  container.dataset.rangeStart = rangeStart.getTime();
  const envWrap = document.getElementById("ganttWrap");
  if (envWrap) {
    envWrap.addEventListener("mousemove", (e) => {
      const r = envWrap.getBoundingClientRect();
      const xTrack = e.clientX - r.left - labelWidth;
      if (xTrack < 0) {
        ganttLinkCursor(null);
        return;
      }
      const ms =
        rangeStart.getTime() + (xTrack / GANTT_PX_PER_HOUR) * 3600000;
      ganttLinkCursor(ms);
      const infoEl = document.getElementById("ganttFiltracionCursorInfo");
      if (infoEl && typeof FIL_CURSOR_READOUT === "function")
        infoEl.textContent = FIL_CURSOR_READOUT(ms);
    });
    envWrap.addEventListener("mouseleave", () => {
      ganttLinkCursor(null);
      const infoEl = document.getElementById("ganttFiltracionCursorInfo");
      if (infoEl) infoEl.textContent = "";
    });
  }
}

// Fila «Cocinas» del Gantt de envasado. Toma los cocimientos del plan de
// T-minus (STATE.seq) y los une en tramos: mientras el siguiente cocimiento
// arranca antes de GANTT_COC_PARADA_H horas, la cocina sigue «cocinando» (los
// aseos y esperas cortas quedan dentro de la línea). Un hueco de esas horas o
// más es una parada y queda en blanco. Es el mismo criterio de «Eventos de
// modulación» en Inicio. Solo dibuja; no cambia ningún dato.
const GANTT_COC_PARADA_H = 12;
// Fuente de la fila COCINAS: el Programa de cocinas que se sube (el Excel de
// Elaboración, js/programa-cocinas.js). Solo si no se ha subido se usa el plan
// de cocinas que proyecta T-minus.
function fuenteCocinasGantt() {
  const pc = typeof PC !== "undefined" && PC && Array.isArray(PC.filas) ? PC.filas : null;
  const real = (pc || [])
    .filter((x) => x.tipo === "coc" && x.inicio != null)
    .map((x) => {
      const fin = x.fin != null ? x.fin : x.inicio + (x.durMin || 0) * 60000;
      const id = x.id === "ponyhg" || x.id === "ponygo" ? "pony" : x.id;
      const hl = typeof pvrHlCoc === "function" ? pvrHlCoc(id) || 0 : 0;
      return { a: x.inicio, z: Math.max(fin, x.inicio + 60000), hl };
    });
  if (real.length) return { tipo: "real", nombre: "Programa de cocinas", corto: "programa de cocinas", archivo: (PC && PC.archivo) || "", cocs: real };
  const seq = typeof STATE !== "undefined" && STATE ? STATE.seq : null;
  const plan = ((seq && seq.rows) || [])
    .filter((r) => r.tipo === "cocimiento" && r.start && r.end)
    .map((r) => ({ a: r.start.getTime(), z: r.end.getTime(), hl: Number(r.cocVolumenHL) || 0 }));
  return { tipo: "plan", nombre: "Plan de cocinas de T-minus (proyección)", corto: "plan T-minus", archivo: "", cocs: plan };
}
function tramosCocinasPlan() {
  const coc = fuenteCocinasGantt().cocs.slice().sort((x, y) => x.a - y.a);
  const lim = GANTT_COC_PARADA_H * 3600000;
  const tramos = [];
  coc.forEach((r) => {
    const ult = tramos[tramos.length - 1];
    if (ult && r.a - ult.fin < lim) {
      ult.fin = Math.max(ult.fin, r.z);
      ult.n++;
      ult.hl += r.hl;
    } else tramos.push({ ini: r.a, fin: r.z, n: 1, hl: r.hl });
  });
  return tramos;
}

// Lista de paradas de cocinas (mismo criterio de la fila COCINAS), para las
// vistas de modulación y de equipos y setpoints.
function htmlParadasCocinas(modo) {
  const tramos = tramosCocinasPlan();
  if (!tramos.length) return "";
  const paradas = [];
  for (let i = 0; i + 1 < tramos.length; i++) paradas.push({ para: tramos[i].fin, arranca: tramos[i + 1].ini, ult: tramos[i].n });
  const fin = tramos[tramos.length - 1].fin;
  const ahora = typeof ahoraPlanta === "function" ? ahoraPlanta().getTime() : Date.now();
  const filas = paradas
    .map(
      (p) => `<tr class="${p.arranca < ahora ? "modl-pasado" : ""}"><td>${escapeHtml(fmtDateTime(new Date(p.para)))}</td><td><span class="sp-turno">${typeof spTurno === "function" ? spTurno(p.para) : ""}</span></td><td>${escapeHtml(fmtDateTime(new Date(p.arranca)))}</td><td><b>${escapeHtml(fmtDuration(p.arranca - p.para))}</b></td></tr>`,
    )
    .join("");
  const nota =
    modo === "utilidades"
      ? (() => {
          const ps = (typeof spConfig === "function" ? spConfig().psi : null) || {};
          return `Mientras la cocina no está trabajando, el setpoint de aire baja (${ps.aireSinCocinasPet ?? 70} PSI con PET envasando, ${ps.aireSinCocinasSinPet ?? 60} PSI sin PET) y, si tampoco hay líneas envasando, el vapor queda sin requerimiento. La fila COCINAS del Gantt muestra estos huecos.`;
        })()
      : "Con la cocina parada se pueden bajar o apagar los servicios de elaboración (vapor de cocción, agua caliente, aire de cocinas). La fila COCINAS del Gantt muestra estos huecos.";
  return `<div class="sp-panel">
      <div class="sp-head"><b class="util-title">Paradas de cocinas</b><span class="util-note">${escapeHtml(fuenteCocinasGantt().nombre)} · huecos de ${GANTT_COC_PARADA_H} h o más sin cocimientos</span></div>
      ${paradas.length
        ? `<div class="table-scroll" style="max-height:320px;"><table class="acu-tabla sp-tabla"><thead><tr><th>La cocina para</th><th>Turno</th><th>Vuelve a arrancar</th><th>Duración</th></tr></thead><tbody>${filas}</tbody></table></div>`
        : `<p class="empty-note">El plan de cocinas no tiene paradas de ${GANTT_COC_PARADA_H} h o más entre cocimientos.</p>`}
      <p class="acu-nota">Último cocimiento ${fuenteCocinasGantt().tipo === "real" ? "del Programa de cocinas" : "del plan"}: termina el ${escapeHtml(fmtDateTime(new Date(fin)))}; después de eso no se sabe cuándo vuelve a cocinar. ${nota}</p>
    </div>`;
}

function htmlFilaCocinasEnvasado(rangeStart, totalWidth, dayLinesHtml) {
  const tramos = tramosCocinasPlan();
  if (!tramos.length) return "";
  const rs = rangeStart.getTime();
  // El Programa de cocinas puede traer meses de historia: solo lo que cae
  // dentro del Gantt se dibuja, recortado a sus bordes.
  const re = rs + (totalWidth / GANTT_PX_PER_HOUR) * 3600000;
  const px = (ms) => ((Math.min(re, Math.max(rs, ms)) - rs) / 3600000) * GANTT_PX_PER_HOUR;
  const nf = (v) => Math.round(v).toLocaleString("es-CO");
  let html = "";
  tramos.forEach((t, i) => {
    if (t.fin <= rs || t.ini >= re) {
      const sig0 = tramos[i + 1];
      // Hueco que sí entra al Gantt aunque el tramo quede afuera.
      if (sig0 && sig0.ini > rs && t.fin < re) {
        const gl = px(t.fin), gw = px(sig0.ini) - gl;
        if (gw > 0) html += `<div class="gantt-coc-parada" style="left:${gl}px;width:${gw}px;" title="${escapeHtml(`Cocinas paradas · ${fmtDateTime(new Date(t.fin))} → ${fmtDateTime(new Date(sig0.ini))} (${fmtDuration(sig0.ini - t.fin)}) sin cocimientos`)}">${gw >= 80 ? `<span>Parada ${escapeHtml(fmtDuration(sig0.ini - t.fin))}</span>` : ""}</div>`;
      }
      return;
    }
    const left = px(t.ini);
    const width = Math.max(3, px(t.fin) - left);
    const tit = `Cocinas cocinando · ${fmtDateTime(new Date(t.ini))} → ${fmtDateTime(new Date(t.fin))} (${fmtDuration(t.fin - t.ini)}) · ${t.n} cocimiento(s)${t.hl > 0 ? ` · ${nf(t.hl)} hL` : ""}`;
    html += `<div class="gantt-coc-linea" style="left:${left}px;width:${width}px;" title="${escapeHtml(tit)}"></div>`;
    const sig = tramos[i + 1];
    if (sig) {
      const gl = px(t.fin);
      const gw = px(sig.ini) - gl;
      const titP = `Cocinas paradas · ${fmtDateTime(new Date(t.fin))} → ${fmtDateTime(new Date(sig.ini))} (${fmtDuration(sig.ini - t.fin)}) sin cocimientos`;
      html += `<div class="gantt-coc-parada" style="left:${gl}px;width:${gw}px;" title="${escapeHtml(titP)}">${gw >= 80 ? `<span>Parada ${escapeHtml(fmtDuration(sig.ini - t.fin))}</span>` : ""}</div>`;
    }
  });
  return `
        <div class="gantt-row gantt-coc-row">
          <div class="lane-label">COCINAS<small>${escapeHtml(fuenteCocinasGantt().corto)}</small></div>
          <div class="lane-track" style="width:${totalWidth}px;">
            <div class="day-lines" style="left:0; width:${totalWidth}px;">${dayLinesHtml}</div>
            ${html}
          </div>
        </div>`;
}

/* =========================================================================
   6.6) GANTT — línea de tiempo de la COCINA (cada cocimiento + aseos)
   ========================================================================= */
function renderGanttCocina(seq, weekStartRaw) {
  const container = document.getElementById("ganttCocinaContainer");
  if (!container) return;
  if (!seq || !seq.rows.length) {
    container.innerHTML =
      '<p class="empty-note">Sin cocimientos programados esta semana.</p>';
    return;
  }
  const weekStart = new Date(
    Date.UTC(
      weekStartRaw.getUTCFullYear(),
      weekStartRaw.getUTCMonth(),
      weekStartRaw.getUTCDate(),
    ),
  );
  const rows = seq.rows;
  const lastEnd = rows.reduce(
    (max, r) => (r.end.getTime() > max ? r.end.getTime() : max),
    rows[0].end.getTime(),
  );
  const firstStart = rows.reduce(
    (min, r) => (r.start.getTime() < min ? r.start.getTime() : min),
    rows[0].start.getTime(),
  );
  // Las fechas límite pueden caer más tarde que el último cocimiento (ese es justo el conflicto),
  // así que el rango del Gantt debe cubrir también todas las fechas límite definidas.
  const deadlines = [];
  rows.forEach((r) => {
    if (r.deadline) deadlines.push(r.deadline.getTime());
  });
  const lastDeadline = deadlines.length ? Math.max(...deadlines) : lastEnd;
  // Calendario real: medianoche del primer día que hay que mostrar.
  const rangeStart = medianochePlanta(
    Math.min(firstStart, weekStart.getTime()),
  );
  const rangeEndTime = Math.max(lastEnd, lastDeadline);
  const totalHours = Math.max(
    24,
    Math.ceil((rangeEndTime - rangeStart.getTime()) / 3600000),
  );
  const totalDays = Math.ceil(totalHours / 24);
  const dayWidth = 24 * GANTT_PX_PER_HOUR;
  const totalWidth = totalDays * dayWidth;
  const labelWidth = 96;

  let dayHeaderHtml =
    '<div class="lane-label" style="background:var(--bg2); border-right:1px solid var(--line);"></div>';
  for (let d = 0; d < totalDays; d++) {
    const day = addDays(rangeStart, d);
    dayHeaderHtml += `<div class="day-cell" style="width:${dayWidth}px;"><b>${fmtDate(day)}</b></div>`;
  }

  let dayLinesHtml = "";
  for (let d = 1; d < totalDays; d++) {
    dayLinesHtml += `<div class="day-line" style="left:${d * dayWidth}px;"></div>`;
  }

  // Una línea punteada por cada fecha límite única (una por mosto con producción esta semana).
  const deadlineByMosto = {};
  rows.forEach((r) => {
    if (r.mostoId && r.deadline) deadlineByMosto[r.mostoId] = r.deadline;
  });
  let deadlineLinesHtml = "";
  Object.keys(deadlineByMosto).forEach((mostoId) => {
    const dl = deadlineByMosto[mostoId];
    const left =
      ((dl.getTime() - rangeStart.getTime()) / 3600000) * GANTT_PX_PER_HOUR;
    const bg = colorForMosto(mostoId);
    const excedida = seq.capacityWarnings.some(
      (w) => w.mostoId === mostoId && w.tipo === "deadline",
    );
    deadlineLinesHtml += `<div class="deadline-line" style="left:${left}px; border-color:${excedida ? "var(--danger)" : bg};" title="${escapeHtml("Fecha límite de " + (MOSTO_CATALOG.find((m) => m.id === mostoId) || {}).nombre + ": " + fmtDateTime(dl))}">
      <span style="background:${excedida ? "var(--danger)" : bg};">${escapeHtml((MOSTO_CATALOG.find((m) => m.id === mostoId) || {}).nombre || mostoId)} límite</span>
    </div>`;
  });

  let blocksHtml = "";
  rows.forEach((r) => {
    const left =
      ((r.start.getTime() - rangeStart.getTime()) / 3600000) *
      GANTT_PX_PER_HOUR;
    const width = Math.max(
      5,
      ((r.end.getTime() - r.start.getTime()) / 3600000) * GANTT_PX_PER_HOUR,
    );
    const dur = fmtDuration(r.end - r.start);
    if (r.tipo === "aseo") {
      const titleAttr = escapeHtml(
        `${r.nombre} · ${fmtDateTime(r.start)} → ${fmtDateTime(r.end)} (${dur})`,
      );
      blocksHtml += `<div class="block changeover" style="left:${left}px; width:${width}px;" title="${titleAttr}"><b>🧽</b></div>`;
    } else {
      const bg = colorForMosto(r.mostoId);
      const showText = width >= 22;
      const borderStyle = r.violaDeadline
        ? "box-shadow:inset 0 0 0 2px var(--danger); outline:2px solid var(--danger); outline-offset:-2px;"
        : "";
      // Los avisos de este bloque van en el tooltip, no en un bloque de texto
      // aparte: se leen pasando el cursor por encima de la marca.
      const avisos = (
        (seq && seq.capacityWarnings) ||
        []
      ).filter((w) => w.blockLabel && w.blockLabel === r.blockLabel);
      const titleAttr = escapeHtml(
        [
          `${r.nombre} · Cocimiento ${r.n} · ${fmtDateTime(r.start)} → ${fmtDateTime(r.end)} (${dur})`,
          r.blockLabel || null,
          r.deadline ? `Envasado que cubre: ${fmtDateTime(r.deadline)}` : null,
          r.violaDeadline ? "⚠️ Excede su fecha límite" : null,
          ...avisos.map(
            (w) =>
              "⚠️ " +
              (typeof formatCapacityWarning === "function"
                ? formatCapacityWarning(w)
                : w.detalle || ""),
          ),
        ]
          .filter(Boolean)
          .join("\n"),
      );
      blocksHtml += `<div class="block" style="left:${left}px; width:${width}px; background:${bg}; ${borderStyle}" title="${titleAttr}">${showText ? `<b>${escapeHtml(r.nombre)}${r.violaDeadline ? " ⚠️" : ""}</b><span>${dur}</span>` : ""}</div>`;
    }
  });

  // hL a envasar por marca (de la programación de cocinas) + cuánto sale de
  // inventario y cuánto hay que cocinar.
  const planResults =
    (typeof STATE !== "undefined" && STATE && STATE.plan && STATE.plan.results) ||
    [];
  const porMarca = {};
  planResults.forEach((r) => {
    const t =
      porMarca[r.mostoId] ||
      (porMarca[r.mostoId] = { envasar: 0, inv: 0, cocinar: 0, coc: 0 });
    t.envasar += Number(r.volumenEnvasar) || 0;
    t.inv += Number(r.inventarioUsadoHL) || 0;
    t.cocinar += Number(r.volumenCocinar) || 0;
    t.coc += Number(r.numCocimientos) || 0;
  });
  const nf = (x) => Math.round(x).toLocaleString("es-CO");
  const legendItems = MOSTO_CATALOG.map((m) => {
    const t = porMarca[m.id];
    const vol = t
      ? ` — <b>${nf(t.envasar)} hL a envasar</b>` +
        (t.inv > 0 ? ` · ${nf(t.inv)} de inventario` : "") +
        (t.cocinar > 1 ? ` · ${nf(t.cocinar)} a cocinar (${t.coc} coc.)` : "")
      : "";
    return `<div class="item"><span class="sw" style="background:${colorForMosto(m.id)}"></span>${escapeHtml(m.nombre)}${vol}</div>`;
  }).join("");
  const totalEnvasar = Object.values(porMarca).reduce(
    (a, t) => a + t.envasar,
    0,
  );
  const extraItems =
    (totalEnvasar > 0
      ? `<div class="item"><span class="sw" style="background:transparent;"></span><b>TOTAL ${nf(totalEnvasar)} hL a envasar</b></div>`
      : "") +
    `<div class="item"><span class="sw" style="background:repeating-linear-gradient(45deg,var(--changeover-c1),var(--changeover-c1) 3px,var(--changeover-c2) 3px,var(--changeover-c2) 6px);"></span>Aseo (CIP)</div>` +
    `<div class="item"><span class="sw" style="background:var(--danger); outline:2px solid var(--danger);"></span>Excede fecha límite</div>`;

  container.innerHTML = `
    <div id="ganttCocinaScroll" style="overflow-x:auto; padding:0 0 16px;">
      <div style="position:relative; width:${labelWidth + totalWidth}px;">
        <div class="day-header">${dayHeaderHtml}</div>
        <div class="gantt-row">
          <div class="lane-label">COCINA<small>compartida</small></div>
          <div class="lane-track" style="width:${totalWidth}px; height:64px;">
            <div class="day-lines" style="left:0; width:${totalWidth}px;">${dayLinesHtml}${deadlineLinesHtml}</div>
            ${blocksHtml}
          </div>
        </div>
      </div>
    </div>
    <div class="legend">${legendItems}${extraItems}</div>
  `;
}

/* =========================================================================
   6.7) GANTT — FILTRACIÓN (entrada manual)
        El usuario ya NO carga un Excel: ingresa a mano
          · por fila: hL por diluir, marca y orden de dilución
          · global : tamaño de ciclo (hL), duración del cambio de ciclo,
                     duración del CIP de cambio a Light, flujo de filtración
                     (hL/h) y el tiempo cero I0 (arranque de la filtración).
        A partir de eso se calcula la línea de tiempo: se ordenan las filas por
        "orden de dilución", se arranca en I0 y para cada bloque de marca se
        filtran sus hL al flujo indicado, insertando un "cambio de ciclo" cada
        vez que se completa un ciclo y un "CIP cambio a Light" antes de cada
        marca Light. Se dibuja con las mismas clases/colores que los demás Gantt.
   ========================================================================= */

// Reglas de color específicas de Filtración (categorías más generales que las
// del Gantt de envasado: ESTANDAR, LIGHT, PILSEN, PONY, ASEO...). Se intenta
// primero reutilizar PACKAGING_COLOR_RULES para que, cuando coincida una marca
// exacta, el color sea IDÉNTICO al usado en el Gantt de envasado.
const FILTRACION_ASEO_RE = /\baseo\b|\blimpieza\b|\bcip\b|\bsanitiz|cambio de ciclo/;
const FILTRACION_BRAND_FALLBACK = [
  { test: /estandar|standard/i, bg: "#FFF536", fg: "#000000" },
  { test: /\blight\b/i, bg: "#95DDD2", fg: "#000000" },
  { test: /pilsen/i, bg: "#F2382E", fg: "#000000" },
  { test: /pony.*\bgo\b|\bpmg\b/i, bg: "#C77CA0", fg: "#000000" },
  { test: /pony/i, bg: "#E2A1B8", fg: "#000000" },
  { test: /poker/i, bg: "#B22D32", fg: "#000000" },
  { test: /cost/i, bg: "#7EAD50", fg: "#000000" },
];
// Paleta de respaldo tomada de los acentos ya definidos en :root de style.css,
// para cualquier marca que no calce con ninguna regla anterior.
const FILTRACION_PALETTE = [
  "#74a7ff",
  "#f8c84c",
  "#4caf82",
  "#f39a2d",
  "#c98f5e",
  "#9fb8d8",
];
function colorForFiltracion(marca, cache) {
  const norm = normalizeText(marca);
  if (FILTRACION_ASEO_RE.test(norm)) return { aseo: true };
  // Se prueba también contra el texto normalizado (sin tildes): las reglas están
  // escritas sin acento y una marca como "Águila" no matchearía /aguila/i.
  const packagingRule = PACKAGING_COLOR_RULES.find(
    (r) => r.test.test(marca) || r.test.test(norm),
  );
  if (packagingRule)
    return { bg: packagingRule.bg, fg: packagingRule.fg, aseo: false };
  const fallbackRule = FILTRACION_BRAND_FALLBACK.find(
    (r) => r.test.test(marca) || r.test.test(norm),
  );
  if (fallbackRule)
    return { bg: fallbackRule.bg, fg: fallbackRule.fg, aseo: false };
  const mostoId = matchMosto(marca, MOSTO_CATALOG);
  if (mostoId) return { bg: colorForMosto(mostoId), fg: "#000000", aseo: false };
  if (!cache.map) cache.map = {};
  const key = norm || "—";
  if (!(key in cache.map)) {
    const idx = Object.keys(cache.map).length % FILTRACION_PALETTE.length;
    cache.map[key] = { bg: FILTRACION_PALETTE[idx], fg: "#000000", aseo: false };
  }
  return cache.map[key];
}

/* ---- Estado editable (se guarda en este navegador) --------------------- */
const FILTRACION_LS_KEY = "planFiltracion";

// La filtración se planea por MARCA (Costeñita, Poker, Águila, Águila Light,
// Pilsen, Pony GO, Pony HG), no por mosto: lo que se diluye y se envasa es una
// marca concreta. De un SKU del plan ("Poker BR 1000cc X 13") se saca su marca.
function marcaFiltracionDe(texto) {
  const n = normalizeText(texto || "");
  if (!n) return "";
  if (n.includes("cost")) return "Costeñita";
  if (n.includes("light") || /a\s+lig/.test(n)) return "Águila Light";
  if (n.includes("pilsen") || /^pil\b/.test(n)) return "Pilsen";
  if (n.includes("poker") || /^pok\b/.test(n)) return "Poker";
  if (n.includes("pony") || /^pmg?\b/.test(n))
    return typeof ponyVariante === "function" &&
      ponyVariante(texto) === "go"
      ? "Pony GO"
      : "Pony HG";
  if (n.includes("aguila") || /^ag\b/.test(n)) return "Águila";
  return String(texto).trim();
}

// Si no hay plan cargado todavía, estas son las marcas de siempre.
const FILTRACION_MARCAS_BASE = [
  "Costeñita",
  "Poker",
  "Águila",
  "Águila Light",
  "Pilsen",
  "Pony GO",
  "Pony HG",
];

// Marcas seleccionables: las que de verdad se están envasando en el plan
// cargado; si no hay plan, la lista base.
function marcasFiltracionDisponibles() {
  const set = new Set();
  if (typeof STATE !== "undefined" && STATE && STATE.mergedByTrain) {
    (typeof TRAINS !== "undefined" ? TRAINS : []).forEach((t) => {
      (STATE.mergedByTrain[t] || []).forEach((b) => {
        if (b && b.type === "production" && b.name) {
          const m = marcaFiltracionDe(b.name);
          if (m) set.add(m);
        }
      });
    });
  }
  if (!set.size) FILTRACION_MARCAS_BASE.forEach((m) => set.add(m));
  return [...set].sort((a, b) => a.localeCompare(b, "es"));
}
// Los dos filtros de la planta. Cada uno guarda sus propios parámetros (flujo,
// tamaño de ciclo, duraciones), porque no rinden igual: al cambiar de filtro se
// recuperan los valores de ese filtro en vez de arrastrar los del otro.
const FILTROS = ["Schenk", "Steinecker"];
const FILTRACION_CAMPOS_POR_FILTRO = [
  "filas",
  "flujoHLh",
  "cicloHL",
  "cambioCicloH",
  "cipLightH",
  "filtroNuevo",
  "restanteCicloHL",
];
const FILTRACION_STATE = {
  filtro: "Schenk",
  porFiltro: {},
  i0: "",
  flujoHLh: 0,
  cicloHL: 0,
  cambioCicloH: 0,
  cipLightH: 0,
  // true  = el filtro arranca nuevo en I0 → el primer ciclo tiene capacidad
  //         completa (cicloHL) antes del primer cambio de ciclo.
  // false = el filtro ya venía usado → "restanteCicloHL" dice cuántos hL le
  //         quedan al ciclo actual, así el primer cambio de ciclo se adelanta.
  filtroNuevo: true,
  restanteCicloHL: 0,
  // Tasa a la que las líneas de envasado vacían los BBTs (hL/h). Si queda en 0
  // y hay un instructivo cargado, se usa la velocidad efectiva real de las
  // líneas activas en cada instante (velocidad × eficiencia).
  desalojoHLh: 0,
  filas: [{ orden: 1, marca: "", hl: 0 }],
  // true = se oculta la configuración (parámetros + tabla) para dejar el Gantt
  // de filtración pegado debajo del de envasado y poder compararlos.
  cfgOculta: false,
  // Modo manual de cada BBT, por nombre de equipo:
  //   "auto"     — lo decide la simulación (por defecto)
  //   "enviando" — está enviando a envasado: NO se llena
  //   "llenar"   — disponible para llenar: NO envía
  // Son excluyentes porque un BBT no envía mientras se está llenando.
  bbtModo: {},
};
(function loadFiltracionState() {
  try {
    const raw = JSON.parse(localStorage.getItem(FILTRACION_LS_KEY) || "null");
    if (raw && typeof raw === "object") {
      FILTRACION_STATE.i0 = typeof raw.i0 === "string" ? raw.i0 : "";
      FILTRACION_STATE.flujoHLh = Number(raw.flujoHLh) || 0;
      FILTRACION_STATE.cicloHL = Number(raw.cicloHL) || 0;
      FILTRACION_STATE.cambioCicloH = Number(raw.cambioCicloH) || 0;
      FILTRACION_STATE.cipLightH = Number(raw.cipLightH) || 0;
      FILTRACION_STATE.filtroNuevo = raw.filtroNuevo !== false;
      FILTRACION_STATE.restanteCicloHL = Number(raw.restanteCicloHL) || 0;
      FILTRACION_STATE.desalojoHLh = Number(raw.desalojoHLh) || 0;
      FILTRACION_STATE.cfgOculta = !!raw.cfgOculta;
      FILTRACION_STATE.bbtModo =
        raw.bbtModo && typeof raw.bbtModo === "object" ? raw.bbtModo : {};
      const normFilas = (arr) =>
        (Array.isArray(arr) ? arr : []).map((f, i) => ({
          orden: f.orden === "" || f.orden == null ? i + 1 : Number(f.orden),
          marca: String(f.marca || ""),
          hl: Number(f.hl) || 0,
        }));
      if (Array.isArray(raw.filas) && raw.filas.length)
        FILTRACION_STATE.filas = normFilas(raw.filas);
      // Filtro activo y lo guardado de cada filtro. Sin esto, al recargar todo
      // se atribuía al primer filtro y las secuencias se cruzaban.
      FILTRACION_STATE.filtro = FILTROS.includes(raw.filtro)
        ? raw.filtro
        : FILTROS[0];
      FILTRACION_STATE.porFiltro = {};
      if (raw.porFiltro && typeof raw.porFiltro === "object") {
        FILTROS.forEach((f) => {
          const g = raw.porFiltro[f];
          if (!g || typeof g !== "object") return;
          const dest = {};
          FILTRACION_CAMPOS_POR_FILTRO.forEach((k) => {
            if (g[k] === undefined) return;
            dest[k] =
              k === "filas"
                ? normFilas(g[k])
                : k === "filtroNuevo"
                  ? g[k] !== false
                  : Number(g[k]) || 0;
          });
          FILTRACION_STATE.porFiltro[f] = dest;
        });
      }
      // Los parámetros en pantalla son los del filtro activo.
      cargarParamsDelFiltro(FILTRACION_STATE.filtro);
    }
  } catch (_) {}
})();
function saveFiltracionState() {
  // Antes de guardar, se archivan los parámetros actuales bajo el filtro activo.
  guardarParamsDelFiltro();
  try {
    localStorage.setItem(FILTRACION_LS_KEY, JSON.stringify(FILTRACION_STATE));
  } catch (_) {}
}

// Guarda los parámetros que están en pantalla dentro del filtro seleccionado.
function guardarParamsDelFiltro() {
  const f = FILTRACION_STATE.filtro || FILTROS[0];
  if (!FILTRACION_STATE.porFiltro) FILTRACION_STATE.porFiltro = {};
  const dest = (FILTRACION_STATE.porFiltro[f] =
    FILTRACION_STATE.porFiltro[f] || {});
  FILTRACION_CAMPOS_POR_FILTRO.forEach((k) => {
    dest[k] = FILTRACION_STATE[k];
  });
}

// Trae al estado activo los parámetros guardados del filtro indicado.
function cargarParamsDelFiltro(f) {
  const src =
    (FILTRACION_STATE.porFiltro && FILTRACION_STATE.porFiltro[f]) || null;
  if (!src) return false;
  FILTRACION_CAMPOS_POR_FILTRO.forEach((k) => {
    if (src[k] !== undefined) FILTRACION_STATE[k] = src[k];
  });
  return true;
}

/* ---- Cálculo de la línea de tiempo ----------------------------------- */
function buildFiltracionPlan(st) {
  const i0 = parseInputDateTimeUTC(st.i0);
  const flujo = Number(st.flujoHLh) || 0;
  const ciclo = Number(st.cicloHL) || 0;
  const cambioH = Number(st.cambioCicloH) || 0;
  const cipH = Number(st.cipLightH) || 0;
  const filtroNuevo = st.filtroNuevo !== false;
  // Capacidad del primer ciclo: completa si el filtro está nuevo; si no, los hL
  // que el usuario indica que le faltan al ciclo actual (acotado a [1, cicloHL]).
  let primerCicloHL = ciclo;
  if (!filtroNuevo && ciclo > 0) {
    const r = Number(st.restanteCicloHL);
    primerCicloHL = r > 0 ? Math.min(r, ciclo) : ciclo;
  }

  const filas = (st.filas || [])
    .map((f, i) => ({
      orden: Number(f.orden),
      marca: String(f.marca || "").trim(),
      hl: Number(f.hl) || 0,
      _i: i,
    }))
    .filter((f) => f.marca && f.hl > 0)
    .sort(
      (a, b) =>
        (isNaN(a.orden) ? 1e9 : a.orden) - (isNaN(b.orden) ? 1e9 : b.orden) ||
        a._i - b._i,
    );

  if (!i0)
    return {
      ok: false,
      error: "Ingresa el tiempo cero (I0) para ubicar el inicio de la filtración.",
    };
  if (!(flujo > 0))
    return {
      ok: false,
      error: "Ingresa el flujo de filtración (hL/h) para calcular las duraciones.",
    };
  if (!filas.length)
    return {
      ok: false,
      error: "Agrega al menos una fila con marca y hL por diluir.",
    };

  const segments = [];
  let cursor = i0.getTime();
  let nCip = 0;
  let nCambios = 0;

  // Modelo de ciclos: un ciclo se llena SIEMPRE hasta "ciclo" hL, aunque para
  // ello se combinen hL de marcas distintas dentro del mismo ciclo (no se hace
  // cambio de ciclo solo por cambiar de marca). Única excepción: Light.
  //   · de Light  -> otra marca en el mismo ciclo: permitido.
  //   · de otra marca -> Light en el mismo ciclo: NO. Antes de una corrida
  //     Light se cierra el ciclo si ya tiene hL de otra marca.
  const cicloCap = ciclo > 0 ? ciclo : Infinity;
  let capRestante = filtroNuevo
    ? cicloCap
    : Math.min(primerCicloHL > 0 ? primerCicloHL : cicloCap, cicloCap);
  let cicloTieneNoLight = !filtroNuevo && capRestante < cicloCap - 1e-6;
  let nCiclo = 1;
  let prevWasLight = false;

  // `absorbido` = el cierre lo cubre el CIP de cambio a Light: se reinicia el
  // ciclo pero NO se dibuja ni se cuenta un "cambio de ciclo" aparte, porque el
  // cambio de ciclo va DENTRO de ese CIP. Antes salían los dos pegados (media
  // hora de cambio + las 8 h del CIP) y se contaba un cambio de ciclo que en la
  // planta no existe como tal.
  function cerrarCiclo(absorbido) {
    if (cambioH > 0 && !absorbido) {
      segments.push({
        tipo: "cambio",
        marca: "Cambio de ciclo",
        start: new Date(cursor),
        durH: cambioH,
      });
      cursor += cambioH * 3600000;
      nCambios += 1;
    }
    capRestante = cicloCap;
    cicloTieneNoLight = false;
    nCiclo += 1;
  }

  filas.forEach((f, idx) => {
    const isLight = /\blight\b/.test(normalizeText(f.marca));

    // CIP solo al cambiar de [otra marca] -> [Light]. No hay CIP entre Light y
    // Light, ni cuando la filtración arranca directamente con Light (idx 0): se
    // asume que ese aseo ya se hizo antes de I0.
    const habraCipLight = isLight && !prevWasLight && cipH > 0 && idx > 0;

    // Regla Light: un ciclo no puede pasar de [otra marca] -> [Light]. Si además
    // toca CIP de cambio a Light, ese CIP YA INCLUYE el cambio de ciclo: se
    // cierra el ciclo en silencio y solo se dibuja el CIP.
    if (
      isLight &&
      Number.isFinite(cicloCap) &&
      cicloTieneNoLight &&
      capRestante < cicloCap - 1e-6
    ) {
      cerrarCiclo(habraCipLight);
    }

    if (habraCipLight) {
      segments.push({
        tipo: "cip",
        marca: "CIP cambio a Light",
        start: new Date(cursor),
        durH: cipH,
        incluyeCambioCiclo: true,
      });
      cursor += cipH * 3600000;
      nCip += 1;
    }

    let pending = f.hl;
    while (pending > 1e-6) {
      if (capRestante <= 1e-6) cerrarCiclo(); // ciclo lleno -> uno nuevo
      const take = Math.min(pending, capRestante);
      segments.push({
        tipo: "fil",
        marca: f.marca,
        start: new Date(cursor),
        durH: take / flujo,
        hl: take,
        flujo,
        cicloNum: Number.isFinite(cicloCap) ? nCiclo : 0,
      });
      cursor += (take / flujo) * 3600000;
      pending -= take;
      capRestante -= take;
      if (!isLight) cicloTieneNoLight = true;
    }
    prevWasLight = isLight;
  });

  return {
    ok: true,
    segments,
    i0,
    end: new Date(cursor),
    nCip,
    nCambios,
    nCiclos: Number.isFinite(cicloCap) ? nCiclo : 0,
    totalHL: filas.reduce((s, f) => s + f.hl, 0),
    filas: filas.length,
    filtroNuevo,
    primerCicloHL: ciclo > 0 ? primerCicloHL : 0,
  };
}

/* ---- Dibujo del Gantt (mismas clases CSS que envasado/cocina) --------- */
function renderGanttFiltracion(plan) {
  const container = document.getElementById("ganttFiltracionContainer");
  const legendEl = document.getElementById("ganttFiltracionLegend");
  const totalsEl = document.getElementById("ganttFiltracionTotals");
  if (!container) return;
  container.classList.remove("hidden");

  if (!plan || !plan.ok) {
    container.innerHTML = `<p class="empty-note">${escapeHtml(
      (plan && plan.error) || "Completa los parámetros de filtración.",
    )}</p>`;
    if (legendEl) legendEl.innerHTML = "";
    if (totalsEl) totalsEl.textContent = "";
    const info = document.getElementById("ganttFiltracionCursorInfo");
    if (info) info.textContent = "";
    const al = document.getElementById("ganttFiltracionAlert");
    if (al) al.innerHTML = "";
    FIL_CURSOR_READOUT = null;
    ganttLinkCursor(null);
    return;
  }

  const segments = plan.segments;

  // Escala: la MÍNIMA con la que TODAS las bandas alcanzan a mostrar su texto.
  // Se mira tramo por tramo cuánto ancho pide el suyo (marca y mosto medidos de
  // verdad, no un ancho a ojo) y se toma el que más exige. Así ninguna banda
  // queda más larga de lo que necesita para leerse.
  {
    let px = GANTT_PX_PER_HOUR;
    segments.forEach((s) => {
      if (s.tipo !== "fil" || !(s.durH > 0)) return;
      const mid = matchMosto(s.marca, MOSTO_CATALOG);
      const mNom = mid
        ? (MOSTO_CATALOG.find((mm) => mm.id === mid) || {}).nombre || ""
        : "";
      px = Math.max(px, anchoMinimoBanda(s.marca, mNom) / s.durH);
    });
    FIL_PX_PER_HOUR = Math.min(140, Math.ceil(px));
  }

  // Mismo calendario real que los demás Gantt. Se toma el origen del Gantt de
  // envasado —que ahora también es una medianoche— y se corre de día COMPLETO en
  // día completo hasta el primer día de la filtración: así los dos ejes quedan
  // alineados 1 a 1 y cualquier instante cae en la misma fecha en ambos.
  // La hora del I0 de filtración no define el calendario: se marca sobre él, en
  // el punto que le corresponde del día que le corresponde.
  // Sin Gantt de envasado cargado se usa la medianoche del inicio de filtración.
  const envContainer = document.getElementById("ganttContainer");
  const envRangeStart = envContainer
    ? Number(envContainer.dataset.rangeStart)
    : NaN;
  const primerInicio = segments.reduce(
    (min, s) => Math.min(min, s.start.getTime()),
    plan.i0.getTime(),
  );
  let rangeStart;
  if (Number.isFinite(envRangeStart) && envRangeStart > 0) {
    const DIA_MS = 24 * 3600000;
    let t = envRangeStart;
    while (t > primerInicio) t -= DIA_MS;
    while (t + DIA_MS <= primerInicio) t += DIA_MS;
    rangeStart = new Date(t);
  } else {
    rangeStart = medianochePlanta(primerInicio);
  }
  const lastEndTime = plan.end.getTime();
  const totalHours = Math.max(
    24,
    Math.ceil((lastEndTime - rangeStart.getTime()) / 3600000),
  );
  const totalDays = Math.ceil(totalHours / 24);
  const dayWidth = 24 * FIL_PX_PER_HOUR;
  const totalWidth = totalDays * dayWidth;
  const labelWidth = 96;

  let dayHeaderHtml =
    '<div class="lane-label" style="background:var(--bg2); border-right:1px solid var(--line);"></div>';
  for (let d = 0; d < totalDays; d++) {
    const day = addDays(rangeStart, d);
    dayHeaderHtml += `<div class="day-cell" style="width:${dayWidth}px;"><b>${fmtDate(day)}</b></div>`;
  }

  let dayLinesHtml = "";
  for (let d = 1; d < totalDays; d++) {
    dayLinesHtml += `<div class="day-line" style="left:${d * dayWidth}px;"></div>`;
  }

  const colorCache = {};
  // Una hilera por filtro, igual que el Gantt de envasado tiene una por tren.
  const blocksPorFiltro = {};
  FILTROS.forEach((f) => (blocksPorFiltro[f] = ""));
  segments.forEach((seg) => {
    const filtroSeg = seg.filtro || FILTRACION_STATE.filtro || FILTROS[0];
    let blocksHtml = "";
    const endTime = new Date(seg.start.getTime() + seg.durH * 3600000);
    const left =
      ((seg.start.getTime() - rangeStart.getTime()) / 3600000) *
      FIL_PX_PER_HOUR;
    const width = Math.max(4, seg.durH * FIL_PX_PER_HOUR);
    const dur = fmtDuration(seg.durH * 3600000);
    const showText = width >= 22;

    if (seg.tipo === "fil") {
      // Dentro de la banda: MARCA arriba, MOSTO en medio y el detalle abajo.
      const mostoId = matchMosto(seg.marca, MOSTO_CATALOG);
      const mostoNombre = mostoId
        ? (MOSTO_CATALOG.find((mm) => mm.id === mostoId) || {}).nombre || ""
        : "";
      const ciclo = seg.cicloNum > 0 ? ` · ciclo ${seg.cicloNum}` : "";
      // Compacto para que quepa en la banda sin obligar a alargarla: se le
      // quitan los ceros a la izquierda a la duración (003:20 → 3:20).
      const detalle = `${Math.round(seg.hl).toLocaleString("es-CO")} hL · ${Math.round(
        seg.flujo,
      ).toLocaleString("es-CO")} hL/h · ${String(dur).replace(/^0+(?=\d)/, "")}`;
      const titleAttr = escapeHtml(
        `${seg.marca}${mostoNombre ? ` (Mosto ${mostoNombre})` : ""}${ciclo} · ${fmtDateTime(
          seg.start,
        )} → ${fmtDateTime(endTime)} (${dur}) · ${Math.round(
          seg.hl,
        ).toLocaleString("es-CO")} HL a ${Math.round(seg.flujo).toLocaleString("es-CO")} hL/h`,
      );
      const col = colorForFiltracion(seg.marca, colorCache);
      // Dentro de la banda: marca, mosto y los valores (hL a diluir, flujo y
      // duración). El detalle solo se pinta si el tramo da el ancho — si no,
      // la banda tendría que alargarse solo por ese renglón; queda en el
      // tooltip. La escala la fija marca+mosto (ver más arriba).
      const conDetalle = anchoMinimoBanda(seg.marca, mostoNombre, detalle);
      const soloMarcaMosto = anchoMinimoBanda(seg.marca, mostoNombre);
      const linea = (t, estilo) =>
        `<span style="color:${col.fg};${estilo || ""}">${escapeHtml(t)}</span>`;
      let interior = "";
      if (width >= conDetalle - 1) {
        interior =
          `<b style="color:${col.fg};">${escapeHtml(seg.marca)}</b>` +
          (mostoNombre ? linea(mostoNombre) : "") +
          linea(detalle);
      } else if (width >= soloMarcaMosto - 1) {
        interior =
          `<b style="color:${col.fg};">${escapeHtml(seg.marca)}</b>` +
          (mostoNombre ? linea(mostoNombre) : "");
      } else if (width >= 24) {
        interior = `<b style="color:${col.fg};">${escapeHtml(seg.marca)}</b>`;
      }
      blocksHtml += `<div class="block fil-block" style="left:${left}px; width:${width}px; background:${col.bg}; color:${col.fg};" title="${titleAttr}">${interior}</div>`;
    } else {
      const icon = seg.tipo === "cip" ? "🧼" : "🔁";
      const titleAttr = escapeHtml(
        `${seg.marca} · ${fmtDateTime(seg.start)} → ${fmtDateTime(endTime)} (${dur})` +
          (seg.incluyeCambioCiclo ? " · incluye el cambio de ciclo" : ""),
      );
      blocksHtml += `<div class="block changeover" style="left:${left}px; width:${width}px;" title="${titleAttr}">${
        showText ? `<b>${escapeHtml(seg.marca)}</b><span>${dur}</span>` : `<b>${icon}</b>`
      }</div>`;
    }
    blocksPorFiltro[filtroSeg] =
      (blocksPorFiltro[filtroSeg] || "") + blocksHtml;
  });

  // ---- Cuánto se ha diluido / falta por diluir en un instante -------------
  const totalHLplan = Math.round(plan.totalHL);
  function diluidoHasta(ms) {
    let d = 0;
    for (const s of segments) {
      if (s.tipo !== "fil") continue;
      const a = s.start.getTime();
      const b = a + s.durH * 3600000;
      if (ms >= b) d += s.hl;
      else if (ms > a) d += (s.hl * (ms - a)) / (b - a);
    }
    return Math.min(totalHLplan, d);
  }
  const faltaPorDiluir = (ms) => Math.max(0, totalHLplan - diluidoHasta(ms));

  // ---- Espacio en BBTs — del simulador tanque por tanque (mismo modelo que
  //      la vista "BBTs en el tiempo"):
  //        · el espacio GENERAL crece a medida que el envasado desaloja;
  //        · el espacio POR MARCA solo cuenta los BBT vacíos + los que ya
  //          tienen ESA misma marca (un BBT de Pilsen no es espacio para Light);
  //        · no hay espacio si, para la marca en curso, no queda capacidad.
  const desalojoManual = Number(FILTRACION_STATE.desalojoHLh) || 0;
  const bbtSim =
    typeof simulateBBTLifecycle === "function"
      ? simulateBBTLifecycle(plan)
      : { ok: false };

  let bbtCapTotal = 0;
  let bbtFill0 = 0;
  let fillMs = null;
  let hlSinDiluir = 0;
  let espacioAt = () => ({ general: 0, marca: 0, brand: null });

  if (bbtSim.ok) {
    bbtCapTotal = bbtSim.tanks.reduce((s, t) => s + t.cap, 0);
    bbtFill0 = bbtSim.tanks.reduce(
      (s, t) => s + ((t.niveles[0] && t.niveles[0].hL) || 0),
      0,
    );
    fillMs = bbtSim.fillMs;
    hlSinDiluir = bbtSim.hlSinDiluir;

    const nivelAt = (niveles, ms) => {
      if (!niveles || !niveles.length) return null;
      if (ms <= niveles[0].ms) return niveles[0];
      const last = niveles[niveles.length - 1];
      if (ms >= last.ms) return last;
      let lo = 0;
      let hi = niveles.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (niveles[mid].ms <= ms) lo = mid;
        else hi = mid;
      }
      return niveles[lo];
    };
    const segActivoAt = (ms) => {
      for (const s of segments) {
        if (s.tipo !== "fil") continue;
        const a = s.start.getTime();
        if (ms >= a && ms < a + s.durH * 3600000) return s;
      }
      return null;
    };
    // Igualdad de marca laxa: "aguila light" ~ "light".
    const brandEq = (a, b) =>
      !!a && !!b && (a === b || a.includes(b) || b.includes(a));
    espacioAt = (ms) => {
      const seg = segActivoAt(ms);
      const brand = seg ? (seg.marca || "").trim() || null : null;
      const bk = brand ? normalizeText(brand) : null;
      let general = 0;
      let marca = 0;
      bbtSim.tanks.forEach((t) => {
        const n = nivelAt(t.niveles, ms) || { hL: 0, marca: null };
        const libre = Math.max(0, t.cap - n.hL);
        general += libre;
        if (!bk) return;
        // El BBT tiene que admitir el producto: uno de Pony PET no cuenta como
        // espacio para cerveza aunque esté vacío, ni al revés.
        if (
          typeof bbtAdmiteProducto === "function" &&
          !bbtAdmiteProducto(t, seg && seg.mostoId, brand)
        )
          return;
        // Un BBT VACÍO del todo sirve para cualquier marca que admita: cuenta su
        // capacidad. Un BBT CON LÍQUIDO solo cuenta si es de ESTA misma marca, y
        // solo su hueco (cap − hL), porque se puede rellenar con esa misma marca.
        // Un BBT con líquido de otra marca no cuenta hasta quedar vacío.
        if (n.hL <= 1e-6 || brandEq(normalizeText(n.marca || ""), bk))
          marca += libre;
      });
      return { general, marca, brand };
    };
  }
  const xFill = fillMs
    ? ((fillMs - rangeStart.getTime()) / 3600000) * FIL_PX_PER_HOUR
    : 0;
  const markHtml = fillMs
    ? `<div class="fil-fill-shade" style="left:${xFill}px; width:${Math.max(0, totalWidth - xFill)}px;"></div>` +
      `<div class="fil-fill-mark" style="left:${xFill}px;" title="BBTs llenos"></div>`
    : "";

  container.innerHTML = `
    <div id="ganttFiltracionScroll" style="overflow-x:auto; padding:0 0 16px;">
      <div style="position:relative; width:${labelWidth + totalWidth}px;">
        <div class="day-header">${dayHeaderHtml}</div>
        ${FILTROS.map(
          (f, i) => `
        <div class="gantt-row">
          <div class="lane-label">${escapeHtml(f.toUpperCase())}</div>
          <div class="lane-track" style="width:${totalWidth}px;">
            <div class="day-lines" style="left:0; width:${totalWidth}px;">${dayLinesHtml}</div>
            ${markHtml}
            ${blocksPorFiltro[f] || ""}
            <div class="fil-cursor" hidden></div>
          </div>
        </div>`,
        ).join("")}
      </div>
    </div>
  `;

  // Aviso de BBTs.
  const alertEl = document.getElementById("ganttFiltracionAlert");
  if (alertEl) {
    if (fillMs) {
      const eF = espacioAt(fillMs);
      alertEl.innerHTML = `<div style="border:1px solid rgba(237,28,43,.4); background:rgba(237,28,43,.08); border-radius:4px; padding:10px 14px; margin:6px 0 12px; color:var(--danger); font-size:12.5px;">
        <b>⚠️ No se puede completar la filtración: no hay BBT para la marca en curso.</b>
        ${bbtSim.tanks.length} BBT · ${Math.round(bbtCapTotal).toLocaleString("es-CO")} HL (${Math.round(bbtFill0).toLocaleString("es-CO")} HL ocupados al inicio)${
          desalojoManual > 0
            ? `, desalojo ${Math.round(desalojoManual).toLocaleString("es-CO")} hL/h`
            : ", desalojo según las líneas del instructivo"
}. Un BBT solo admite su misma marca y solo se libera cuando el envasado lo vacía. Sin espacio${eF.brand ? " para " + escapeHtml(eF.brand) : ""} a partir de <b>${fmtDateTime(new Date(fillMs))}</b> — quedarían <b>${Math.round(hlSinDiluir).toLocaleString("es-CO")} HL</b> sin diluir.</div>`;
    } else if (bbtCapTotal <= 0) {
      alertEl.innerHTML = `<div style="color:var(--muted); font-size:11.5px; padding:4px 0 8px;">Marca BBTs disponibles con capacidad en «Equipos / Tanques» para verificar el espacio de dilución.</div>`;
    } else {
      alertEl.innerHTML = `<div style="border:1px solid rgba(76,175,130,.35); background:rgba(76,175,130,.08); border-radius:4px; padding:8px 14px; margin:6px 0 12px; color:var(--ok); font-size:12px;">✓ Hay BBT para toda la filtración · ${bbtSim.tanks.length} BBT · ${Math.round(bbtCapTotal).toLocaleString("es-CO")} HL · ${Math.round(bbtFill0).toLocaleString("es-CO")} HL ocupados al inicio.</div>`;
    }
  }

  // ---- Línea vertical + lectura al pasar el cursor (enlazada con envasado) --
  container.dataset.rangeStart = rangeStart.getTime();
  const infoEl = document.getElementById("ganttFiltracionCursorInfo");
  FIL_CURSOR_READOUT = (ms) => {
    const e = espacioAt(ms);
    return (
      `${fmtDateTime(new Date(ms))}` +
      `  ·  faltan ${Math.round(faltaPorDiluir(ms)).toLocaleString("es-CO")} HL por diluir` +
      (bbtCapTotal > 0
        ? `  ·  espacio BBTs general: ${Math.round(e.general).toLocaleString("es-CO")} HL` +
          (e.brand
            ? `  ·  espacio BBTs ${e.brand}: ${Math.round(e.marca).toLocaleString("es-CO")} HL`
            : "")
        : "")
    );
  };
  container.querySelectorAll(".lane-track").forEach((track) => {
    track.addEventListener("mousemove", (e) => {
      const rect = track.getBoundingClientRect();
      const x = Math.max(0, Math.min(totalWidth, e.clientX - rect.left));
      const ms = rangeStart.getTime() + (x / FIL_PX_PER_HOUR) * 3600000;
      ganttLinkCursor(ms);
      if (infoEl) infoEl.textContent = FIL_CURSOR_READOUT(ms);
    });
    track.addEventListener("mouseleave", () => {
      ganttLinkCursor(null);
      if (infoEl) infoEl.textContent = "";
    });
  });

  // Leyenda (mismas clases .legend/.item/.sw que los demás Gantt).
  const legendMap = {};
  segments.forEach((s) => {
    const key = normalizeText(s.marca);
    if (!(key in legendMap))
      legendMap[key] = { label: s.marca, col: colorForFiltracion(s.marca, colorCache) };
  });
  const legendItems = Object.values(legendMap)
    .map(({ label, col }) => {
      const sw = col.aseo
        ? "background:repeating-linear-gradient(45deg,var(--changeover-c1),var(--changeover-c1) 3px,var(--changeover-c2) 3px,var(--changeover-c2) 6px);"
        : `background:${col.bg};`;
      return `<div class="item"><span class="sw" style="${sw}"></span>${escapeHtml(label)}</div>`;
    })
    .join("");
  if (legendEl) legendEl.innerHTML = legendItems;

  if (totalsEl) {
    // Un renglón por filtro con su propio resumen, y uno final con el conjunto.
    const lineas = (plan.filtrosConPlan || []).map((f) => {
      const p = plan.porFiltro[f];
      return (
        `${f}: ${fmtDateTime(p.i0)} → ${fmtDateTime(p.end)}` +
        `  ·  ${fmtDuration(p.end.getTime() - p.i0.getTime())}` +
        `  ·  ${p.filas} bloque(s)` +
        `  ·  ${Math.round(p.totalHL).toLocaleString("es-CO")} HL` +
        (p.nCiclos ? `  ·  ${p.nCiclos} ciclo(s)` : "") +
        `  ·  ${p.nCambios} cambio(s) de ciclo` +
        `  ·  ${p.nCip} CIP a Light`
      );
    });
    lineas.push(
      `TOTAL de los ${plan.filtrosConPlan.length} filtro(s): ${Math.round(
        plan.totalHL,
      ).toLocaleString("es-CO")} HL a diluir  ·  fin ${fmtDateTime(plan.end)}`,
    );
    totalsEl.innerHTML = lineas
      .map((t, i) =>
        i === lineas.length - 1
          ? `<div style="margin-top:4px; color:var(--text);">${escapeHtml(t)}</div>`
          : `<div>${escapeHtml(t)}</div>`,
      )
      .join("");
  }
}

/* ====================================================================== *
 *  BBTs EN EL TIEMPO — ciclo de vida de cada BBT (tanque por tanque)
 *  Solo para visualización: no toca la alerta ni el cálculo por marca.
 *    · un BBT se llena hasta SU capacidad (no un pool);
 *    · solo admite producto de SU MISMA marca (marca real del inventario,
 *      no el mosto: Costeñita ≠ Poker aunque compartan mosto);
 *    · llenar y enviar a envase no ocurren a la vez en un mismo BBT.
 * ====================================================================== */
function simulateBBTLifecycle(plan) {
  // Se calcula una vez por ciclo de recálculo: lo usan tanto renderGanttFiltracion
  // (espacio en BBTs + aviso) como renderBBTTimeline (Gantt por tanque + gauges).
  if (plan && plan.__bbtSim) return plan.__bbtSim;
  const _memo = (r) => {
    if (plan) {
      try {
        Object.defineProperty(plan, "__bbtSim", { value: r, enumerable: false });
      } catch (_) {}
    }
    return r;
  };
  if (!plan || !plan.ok) {
    return _memo({
      ok: false,
      error:
        (plan && plan.error) ||
        "Completa los parámetros de filtración para simular los BBTs.",
    });
  }
  const nText = (x) => normalizeText(String(x || ""));
  const segments = plan.segments || [];
  const cambioEnvaseMs = (Number(FILTRACION_STATE.cambioEnvaseH) || 0) * 3600000;
  const desalojoManual = Number(FILTRACION_STATE.desalojoHLh) || 0;
  const trainsBlocks =
    (typeof STATE !== "undefined" && STATE && STATE.mergedByTrain) || {};
  const i0ms = plan.i0.getTime();
  const endMs = plan.end.getTime();
  const totalHLplan = Math.round(plan.totalHL || 0);

  const capByKey = {};
  const nameByKey = {};
  // Qué producto admite cada BBT (cerveza / Pony vidrio / Pony PET). Ver la nota
  // en catalog.js: no todo BBT sirve para todo.
  const admiteByKey = {};
  const noDisponible = {};
  if (typeof TANK_CATALOG !== "undefined") {
    (TANK_CATALOG || [])
      .filter((t) => t.tipo === "BBT")
      .forEach((t) => {
        if (t.disponible === false) {
          // Marcado como inexistente o fuera de servicio: se anota para poder
          // descartarlo también si viene en la hoja del inventario.
          noDisponible[nText(t.equipo)] = true;
          return;
        }
        const k = nText(t.equipo);
        capByKey[k] = Number(t.capacidadHL) || 0;
        nameByKey[k] = t.equipo;
        admiteByKey[k] = Array.isArray(t.admite) ? t.admite : null;
      });
  }
  const capVals = Object.values(capByKey).filter((v) => v > 0);
  const capDefault = capVals.length ? Math.max(...capVals) : 1300;

  const slots = [];
  const invKeys = new Set();
  if (typeof INVENTORY_BALANCE !== "undefined") {
    (INVENTORY_BALANCE || [])
      .filter((e) => e.tipo === "BBT")
      .forEach((e, idx) => {
        const k = nText(e.equipo);
        if (noDisponible[k]) return; // no existe: la fila del reporte se ignora
        invKeys.add(k);
        const cap = capByKey[k] || Math.max(Number(e.hL) || 0, capDefault);
        // Un BBT del inventario SIN producto está vacío, no "en envase": si no,
        // el llenado nunca lo tomaba, porque solo busca tanques vacíos. (Antes no
        // se notaba porque los vacíos ni siquiera llegaban del inventario.)
        const hL = Math.max(0, Math.round(Number(e.hL) || 0));
        const vacio = e.vacio === true || hL <= 0;
        slots.push({
          equipo: e.equipo || nameByKey[k] || "BBT " + (idx + 1),
          cap,
          hL,
          brandKey: vacio ? null : nText(e.marcaTexto) || null,
          marca: vacio ? null : (e.marcaTexto || "").trim() || null,
          mostoId: vacio ? null : matchMosto(e.marcaTexto, MOSTO_CATALOG),
          estado: vacio ? "vacio" : "envase",
          libreEn: i0ms,
          admite: admiteByKey[k] || null,
        });
      });
  }
  Object.keys(capByKey).forEach((k) => {
    if (invKeys.has(k)) return;
    slots.push({
      equipo: nameByKey[k] || k.toUpperCase(),
      cap: capByKey[k],
      hL: 0,
      brandKey: null,
      marca: null,
      mostoId: null,
      estado: "vacio",
      libreEn: i0ms,
      admite: admiteByKey[k] || null,
    });
  });
  if (!slots.length) {
    return {
      ok: false,
      error:
        "No hay BBTs disponibles en «Equipos / Tanques» ni en el inventario de producto en proceso.",
    };
  }

  function filAt(ms) {
    for (const s of segments) {
      if (s.tipo !== "fil") continue;
      const a = s.start.getTime();
      const b = a + s.durH * 3600000;
      if (ms >= a && ms < b)
        return {
          flujo: Number(s.flujo) || 0,
          marca: (s.marca || "").trim() || null,
          mostoId: matchMosto(s.marca, MOSTO_CATALOG),
        };
    }
    return { flujo: 0, marca: null, mostoId: null };
  }
  function packAt(ms) {
    const out = [];
    Object.keys(trainsBlocks).forEach((k) => {
      (trainsBlocks[k] || []).forEach((bl) => {
        if (bl.type !== "production") return;
        if (!(bl.start.getTime() <= ms && ms < bl.end.getTime())) return;
        const rate = (Number(bl.velocidad) || 0) * (Number(bl.eficiencia) || 0);
        if (rate > 0)
          out.push({
            nkey: nText(bl.name || bl.codigo),
            mostoId: matchMosto(bl.name || bl.codigo, MOSTO_CATALOG),
            rate,
          });
      });
    });
    return out;
  }
  const packMatches = (slot, p) =>
    slot.brandKey
      ? p.nkey.includes(slot.brandKey) || slot.brandKey.includes(p.nkey)
      : !!slot.mostoId && p.mostoId === slot.mostoId;

  // Modo manual de cada BBT (ver FILTRACION_STATE.bbtModo). "enviando" impide
  // llenarlo y "llenar" impide que envíe: un BBT no envía mientras se llena.
  const modoDe = (equipo) => {
    const m = (FILTRACION_STATE.bbtModo || {})[String(equipo || "").trim()];
    return m === "enviando" || m === "llenar" ? m : "auto";
  };
  const estadoVis = (s, drained) => {
    const modo = modoDe(s.equipo);
    if (modo === "llenar" && s.estado !== "llenando" && s.estado !== "aseo")
      return s.hL > 1e-6 ? "por llenar" : "vacío";
    if (s.estado === "vacio") return "vacío";
    if (s.estado === "llenando") return "llenando";
    if (s.estado === "postllenado") return "lleno";
    if (s.estado === "aseo") return "aseo";
    return drained ? "enviando" : "lleno";
  };

  const dtMs = 5 * 60000;
  const tanks = slots.map((s) => ({
    equipo: s.equipo,
    cap: s.cap,
    admite: s.admite || null,
    hist: [],
    niveles: [],
  }));
  const prev = slots.map(() => null);
  let llenando = null;
  let fillMs = null;
  let hlFiltrados = 0;

  for (let ms = i0ms; ms <= endMs + dtMs; ms += dtMs) {
    slots.forEach((s) => {
      if (s.estado === "postllenado" && s.libreEn <= ms) s.estado = "envase";
      if (s.estado === "aseo" && s.libreEn <= ms) {
        s.estado = "vacio";
        s.brandKey = null;
        s.marca = null;
        s.mostoId = null;
        s.hL = 0;
      }
    });

    const drained = slots.map(() => false);
    const lineas =
      desalojoManual > 0 ? [{ global: true, rate: desalojoManual }] : packAt(ms);
    lineas.forEach((p) => {
      let out = (p.rate * dtMs) / 3600000;
      for (let i = 0; i < slots.length; i++) {
        const s = slots[i];
        if (out <= 1e-6) break;
        if (s.estado !== "envase" || s.hL <= 1e-6) continue;
        // Marcado a mano como "disponible para llenar": no envía.
        if (modoDe(s.equipo) === "llenar") continue;
        if (!p.global && !packMatches(s, p)) continue;
        const take = Math.min(out, s.hL);
        s.hL -= take;
        out -= take;
        drained[i] = true;
        if (s.hL <= 1e-6) {
          s.estado = "aseo";
          s.libreEn = ms + cambioEnvaseMs;
        }
      }
    });

    const f = filAt(ms);
    if (f.flujo > 0) {
      let need = (f.flujo * dtMs) / 3600000;
      let guard = 0;
      while (need > 1e-6 && guard++ < 128) {
        if (!llenando || llenando.estado !== "llenando") {
          // Un BBT solo recibe lo que admite: los de Pony PET no aceptan cerveza
          // ni Pony vidrio, y los de cerveza no aceptan Pony PET. Antes se tomaba
          // el primer tanque vacío que hubiera, sin mirar el producto.
          const sirve = (s) =>
            typeof bbtAdmiteProducto !== "function" ||
            bbtAdmiteProducto(s, f.mostoId, f.marca);
          // Igualdad de marca laxa, la misma de espacioAt: "aguila light" ~ "light".
          const fk = f.marca ? nText(f.marca) : null;
          const mismaMarca = (s) => {
            if (!fk || !s.brandKey) return false;
            return (
              s.brandKey === fk ||
              s.brandKey.includes(fk) ||
              fk.includes(s.brandKey)
            );
          };
          const conHueco = (s) => s.cap - s.hL > 1e-6;
          // Marcado a mano como "enviando": no se llena.
          const libreParaLlenar = (s) => modoDe(s.equipo) !== "enviando";
          llenando =
            // 1) el que ya se está llenando con esta misma marca
            slots.find(
              (s) =>
                s.estado === "llenando" &&
                mismaMarca(s) &&
                conHueco(s) &&
                libreParaLlenar(s),
            ) ||
            // 2) uno que YA TIENE esta misma marca y todavía le cabe: se sigue
            // llenando hasta completar su capacidad. Antes solo se miraban los
            // tanques vacíos, así que ese hueco se desperdiciaba —y el aviso de
            // espacio sí lo contaba, porque espacioAt siempre lo tuvo en cuenta.
            slots.find(
              (s) =>
                s.estado === "envase" &&
                mismaMarca(s) &&
                conHueco(s) &&
                sirve(s) &&
                libreParaLlenar(s),
            ) ||
            // 3) uno vacío que admita el producto
            slots.find(
              (s) =>
                s.estado === "vacio" &&
                s.libreEn <= ms &&
                sirve(s) &&
                libreParaLlenar(s),
            ) ||
            null;
          if (llenando) {
            llenando.estado = "llenando";
            llenando.mostoId = f.mostoId;
            llenando.marca = f.marca;
            llenando.brandKey = f.marca ? nText(f.marca) : null;
          }
        }
        if (!llenando) {
          if (fillMs == null) fillMs = ms;
          break;
        }
        const room = llenando.cap - llenando.hL;
        const take = Math.min(need, room);
        llenando.hL += take;
        hlFiltrados += take;
        need -= take;
        if (llenando.hL >= llenando.cap - 1e-6) {
          llenando.estado = "postllenado";
          llenando.libreEn = ms + cambioEnvaseMs;
          llenando = null;
        }
      }
    }

    slots.forEach((s, i) => {
      const ev = estadoVis(s, drained[i]);
      const mk = s.marca || null;
      tanks[i].niveles.push({ ms, hL: Math.round(s.hL), estadoVis: ev, marca: mk });
      const p = prev[i];
      if (!p || p.ev !== ev || p.mk !== mk) {
        if (p) p.seg.endMs = ms;
        const seg = { estadoVis: ev, marca: mk, startMs: ms, endMs: ms + dtMs };
        tanks[i].hist.push(seg);
        prev[i] = { ev, mk, seg };
      } else {
        p.seg.endMs = ms + dtMs;
      }
    });
  }
  tanks.forEach((t) =>
    t.hist.forEach((h) => (h.endMs = Math.min(h.endMs, endMs))),
  );

  return _memo({
    ok: true,
    i0ms,
    endMs,
    dtMs,
    tanks,
    fillMs,
    hlSinDiluir: Math.max(0, totalHLplan - Math.round(hlFiltrados)),
  });
}

let BBT_TL = null; // {sim, colCache} para el scrubber

function renderBBTTimeline(plan) {
  const gaugesEl = document.getElementById("bbtGauges");
  if (!gaugesEl) return;
  const legendEl = document.getElementById("bbtTimelineLegend");
  const alertEl = document.getElementById("bbtTimelineAlert");
  const info = document.getElementById("bbtTimeInfo");
  const slider = document.getElementById("bbtTimeSlider");

  const sim = simulateBBTLifecycle(plan);
  if (!sim.ok) {
    gaugesEl.innerHTML = `<p class="empty-note">${escapeHtml(sim.error || "Sin datos.")}</p>`;
    if (legendEl) legendEl.innerHTML = "";
    if (alertEl) alertEl.innerHTML = "";
    if (info) info.textContent = "";
    BBT_TL = null;
    return;
  }

  if (legendEl) {
    legendEl.innerHTML =
      `<div class="item"><span class="sw" style="background:repeating-linear-gradient(45deg,var(--changeover-c1),var(--changeover-c1) 3px,var(--changeover-c2) 3px,var(--changeover-c2) 6px);"></span>aseo / cambio</div>` +
      `<div class="item" style="color:var(--muted);">·  el color del tanque es la marca</div>`;
  }

  if (alertEl) {
    alertEl.innerHTML = sim.fillMs
      ? `<div style="border:1px solid rgba(237,28,43,.4); background:rgba(237,28,43,.08); border-radius:4px; padding:8px 14px; margin:6px 0 10px; color:var(--danger); font-size:12px;">Sin BBT libre para recibir a partir de <b>${fmtDateTime(new Date(sim.fillMs))}</b> — quedarían <b>${Math.round(sim.hlSinDiluir).toLocaleString("es-CO")} HL</b> sin diluir.</div>`
      : `<div style="color:var(--muted); font-size:11.5px; padding:2px 0 8px;">${sim.tanks.length} BBT simulados · arrastra la línea de tiempo (o pulsa ▶) para ver el nivel y la marca de cada tanque en cada momento.</div>`;
  }

  BBT_TL = { sim, colCache: {} };
  if (slider) {
    const keep = Number(slider.dataset.frac || 0);
    slider.value = Math.round(Math.max(0, Math.min(1, keep)) * 1000);
  }
  bbtScrubTo(slider ? Number(slider.value) : 0);
}

function bbtNivelAt(niveles, ms) {
  if (!niveles || !niveles.length) return null;
  if (ms <= niveles[0].ms) return niveles[0];
  const last = niveles[niveles.length - 1];
  if (ms >= last.ms) return last;
  let lo = 0;
  let hi = niveles.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (niveles[mid].ms <= ms) lo = mid;
    else hi = mid;
  }
  return niveles[lo];
}

function bbtScrubTo(sliderVal) {
  if (!BBT_TL) return;
  const { sim, colCache } = BBT_TL;
  const frac = Math.max(0, Math.min(1, (Number(sliderVal) || 0) / 1000));
  const ms = sim.i0ms + frac * (sim.endMs - sim.i0ms);
  const slider = document.getElementById("bbtTimeSlider");
  if (slider) slider.dataset.frac = frac;
  const info = document.getElementById("bbtTimeInfo");
  const gaugesEl = document.getElementById("bbtGauges");

  // Mueve también el cursor de los Gantt de envasado/filtración al mismo instante.
  if (typeof ganttLinkCursor === "function") ganttLinkCursor(ms);

  let conProd = 0;
  let libres = 0;
  const cards = sim.tanks
    .map((t) => {
      const n =
        bbtNivelAt(t.niveles, ms) || { hL: 0, estadoVis: "vacío", marca: null };
      const pct = t.cap > 0 ? Math.max(0, Math.min(100, (n.hL / t.cap) * 100)) : 0;
      if (n.hL > 0) conProd++;
      else libres++;
      const modo =
        (FILTRACION_STATE.bbtModo || {})[String(t.equipo || "").trim()] ||
        "auto";
      const fillBg =
        n.estadoVis === "aseo"
          ? "repeating-linear-gradient(45deg,var(--changeover-c1),var(--changeover-c1) 3px,var(--changeover-c2) 3px,var(--changeover-c2) 6px)"
          : n.marca
            ? colorForFiltracion(n.marca, colCache).bg
            : "var(--line)";
      return `<div class="bbt-gauge">
        <div class="name" title="${escapeHtml(t.equipo)}">${escapeHtml(t.equipo)}</div>
        <div class="tank"><div class="fill" style="height:${pct.toFixed(1)}%; background:${fillBg};"></div></div>
        <div class="val">${Math.round(n.hL).toLocaleString("es-CO")}/${Math.round(t.cap).toLocaleString("es-CO")}</div>
        <div class="cap-label" title="${escapeHtml(n.marca || "")}">${n.marca ? escapeHtml(n.marca) : "—"}</div>
        <div class="cap-label" style="color:var(--accent2);">${n.estadoVis}</div>
        <select class="bbt-modo" data-modo="${modo}" data-bbt="${escapeHtml(t.equipo)}" title="Un BBT no envía mientras se llena: aquí se fija a mano cuál de las dos cosas está haciendo.">
          <option value="auto"${modo === "auto" ? " selected" : ""}>Auto</option>
          <option value="enviando"${modo === "enviando" ? " selected" : ""}>Envía</option>
          <option value="llenar"${modo === "llenar" ? " selected" : ""}>Llenar</option>
        </select>
      </div>`;
    })
    .join("");
  if (gaugesEl) {
    gaugesEl.innerHTML = cards;
    // Fijar a mano si el BBT está enviando o disponible para llenar. Son
    // excluyentes: uno marcado como "enviando" no se llena, y uno "por llenar"
    // no envía.
    gaugesEl.querySelectorAll(".bbt-modo").forEach((sel) => {
      // Seguro contra cambios accidentales: al desplazar la página con el cursor
      // encima, la rueda del ratón cambia el valor de un <select> enfocado. Aquí
      // eso significaría poner un BBT a enviar o a llenar sin querer, así que se
      // le quita el foco al primer giro de rueda y la página sigue desplazándose.
      sel.addEventListener("wheel", () => sel.blur(), { passive: true });
      sel.addEventListener("change", () => {
        if (!FILTRACION_STATE.bbtModo) FILTRACION_STATE.bbtModo = {};
        const eq = sel.dataset.bbt;
        if (sel.value === "auto") delete FILTRACION_STATE.bbtModo[eq];
        else FILTRACION_STATE.bbtModo[eq] = sel.value;
        recomputeFiltracion();
      });
    });
  }
  if (info)
    info.textContent = `${fmtDateTime(new Date(ms))}  ·  ${conProd} con producto · ${libres} libres`;
}

/* ---- Panel de UI: parámetros + tabla editable ------------------------- */
// Estado equivalente para un filtro concreto: los parámetros propios de ese
// filtro (guardados en porFiltro) sobre los generales (I0, desalojo…).
function estadoDeFiltro(f) {
  const base = { ...FILTRACION_STATE };
  if (f === FILTRACION_STATE.filtro) return base;
  const g = (FILTRACION_STATE.porFiltro && FILTRACION_STATE.porFiltro[f]) || {};
  FILTRACION_CAMPOS_POR_FILTRO.forEach((k) => {
    base[k] = g[k] !== undefined ? g[k] : k === "filas" ? [] : 0;
  });
  return base;
}

// Un plan por filtro + uno combinado. El combinado une los tramos de los dos
// filtros en una sola línea de tiempo: los BBT los llenan ambos, así que el
// espacio disponible hay que mirarlo con la suma, no con cada uno por aparte.
function buildFiltracionPlanes() {
  const porFiltro = {};
  FILTROS.forEach((f) => {
    porFiltro[f] = buildFiltracionPlan(estadoDeFiltro(f));
  });
  const conPlan = FILTROS.filter((f) => porFiltro[f] && porFiltro[f].ok);
  if (!conPlan.length) {
    const activo = FILTRACION_STATE.filtro || FILTROS[0];
    return { ok: false, error: porFiltro[activo] && porFiltro[activo].error, porFiltro };
  }
  const segments = [];
  conPlan.forEach((f) => {
    (porFiltro[f].segments || []).forEach((s) =>
      segments.push({ ...s, filtro: f }),
    );
  });
  segments.sort((a, b) => a.start - b.start);
  const i0 = new Date(
    Math.min(...conPlan.map((f) => porFiltro[f].i0.getTime())),
  );
  const end = new Date(
    Math.max(...conPlan.map((f) => porFiltro[f].end.getTime())),
  );
  const sum = (k) => conPlan.reduce((a, f) => a + (porFiltro[f][k] || 0), 0);
  return {
    ok: true,
    porFiltro,
    filtrosConPlan: conPlan,
    segments,
    i0,
    end,
    totalHL: sum("totalHL"),
    filas: sum("filas"),
    nCiclos: sum("nCiclos"),
    nCambios: sum("nCambios"),
    nCip: sum("nCip"),
    filtroNuevo: porFiltro[conPlan[0]].filtroNuevo,
  };
}

function recomputeFiltracion() {
  saveFiltracionState();
  const plan = buildFiltracionPlanes();
  renderGanttFiltracion(plan);
  if (typeof renderBBTTimeline === "function") renderBBTTimeline(plan);
}

function renderFiltracionFilas() {
  const wrap = document.getElementById("filtracionFilasWrap");
  if (!wrap) return;
  const rows = FILTRACION_STATE.filas
    .map((f, i) => {
      const marca = String(f.marca || "");
      const opciones = marcasFiltracionDisponibles();
      if (marca && !opciones.includes(marca)) opciones.push(marca);
      const optionsHtml =
        `<option value="">— Marca —</option>` +
        opciones
          .map(
            (m) =>
              `<option value="${escapeHtml(m)}"${m === marca ? " selected" : ""}>${escapeHtml(m)}</option>`,
          )
          .join("");
      return `
      <tr>
        <td><input type="number" step="1" class="cat-input" style="width:80px;"
              data-fil-field="orden" data-fil-idx="${i}" value="${f.orden ?? ""}" /></td>
        <td><select class="cat-input" style="min-width:150px;"
              data-fil-field="marca" data-fil-idx="${i}">${optionsHtml}</select></td>
        <td><input type="number" step="1" min="0" class="cat-input" style="width:120px;"
              data-fil-field="hl" data-fil-idx="${i}" value="${f.hl || ""}" /></td>
        <td class="cat-remove"><button class="btn small" type="button"
              data-fil-remove="${i}" title="Quitar fila">✕</button></td>
      </tr>`;
    })
    .join("");
  wrap.innerHTML = `
    <div style="color:var(--muted); font-size:11.5px; margin-bottom:6px;">Secuencia del filtro <b style="color:var(--accent2);">${escapeHtml(
      FILTRACION_STATE.filtro || FILTROS[0],
    )}</b> — cada filtro lleva su propia lista.</div>
    <table>
      <thead><tr>
        <th>Orden de dilución</th><th>Marca</th><th>hL por diluir</th><th></th>
      </tr></thead>
      <tbody>${rows || '<tr><td colspan="4" class="empty-note">Sin filas. Agrega la primera.</td></tr>'}</tbody>
    </table>`;

  wrap.querySelectorAll("[data-fil-field]").forEach((inp) => {
    const evt = inp.tagName === "SELECT" ? "change" : "input";
    inp.addEventListener(evt, () => {
      const idx = Number(inp.dataset.filIdx);
      const field = inp.dataset.filField;
      if (!FILTRACION_STATE.filas[idx]) return;
      FILTRACION_STATE.filas[idx][field] =
        field === "marca" ? inp.value : inp.value === "" ? "" : Number(inp.value);
      recomputeFiltracion();
    });
  });
  wrap.querySelectorAll("[data-fil-remove]").forEach((btn) => {
    btn.addEventListener("click", () => {
      FILTRACION_STATE.filas.splice(Number(btn.dataset.filRemove), 1);
      renderFiltracionFilas();
      recomputeFiltracion();
    });
  });
}

function initFiltracionPanel() {
  if (document.getElementById("ganttFiltracionPanel")) return;

  const panel = document.createElement("section");
  panel.id = "ganttFiltracionPanel";
  panel.className = "panel";
  panel.innerHTML = `
    <div class="panel-head">
      <h3>Gantt de Filtración</h3>
      <button class="btn small" id="filtracionToggleCfgBtn" type="button">▾ Ocultar configuración</button>
    </div>
    <div class="panel-body">
      <div id="filtracionConfigWrap">
        <div class="fil-params">
          <div class="fil-field">
            <label class="field">Filtro</label>
            <select class="cat-input" id="filFiltro">
              <option value="Schenk">Schenk</option>
              <option value="Steinecker">Steinecker</option>
            </select>
          </div>
          <div class="fil-field">
            <label class="field">Tiempo cero I0 (inicio de filtración)</label>
            <input type="datetime-local" id="filI0" />
          </div>
          <div class="fil-field">
            <label class="field">Flujo de filtración (hL/h)</label>
            <input type="number" min="0" step="1" class="cat-input" id="filFlujo" placeholder="p. ej. 700" />
          </div>
          <div class="fil-field">
            <label class="field">Tamaño de ciclo (hL que dura un ciclo)</label>
            <input type="number" min="0" step="1" class="cat-input" id="filCiclo" placeholder="p. ej. 3000" />
          </div>
          <div class="fil-field">
            <label class="field" style="display:flex;align-items:center;gap:8px;min-height:31px;">
              <input type="checkbox" id="filFiltroNuevo" style="width:16px;height:16px;" />
              Filtro nuevo en I0
            </label>
          </div>
          <div class="fil-field" id="filRestanteField">
            <label class="field">hL que faltan del ciclo actual</label>
            <input type="number" min="0" step="1" class="cat-input" id="filRestanteCiclo" placeholder="p. ej. 1200" />
          </div>
          <div class="fil-field">
            <label class="field">Duración cambio de ciclo (hh:mm:ss)</label>
            <input type="text" class="cat-input cat-time" id="filCambioCiclo" placeholder="0:30:00" />
          </div>
          <div class="fil-field">
            <label class="field">Duración CIP cambio a Light (hh:mm:ss)</label>
            <input type="text" class="cat-input cat-time" id="filCipLight" placeholder="8:00:00" />
          </div>
          <div class="fil-field">
            <label class="field">Desalojo de BBTs (hL/h) — 0 = usar instructivo</label>
            <input type="number" min="0" step="1" class="cat-input" id="filDesalojo" placeholder="auto" />
          </div>
        </div>
        <div class="table-scroll" id="filtracionFilasWrap"></div>
        <div style="margin-top:12px;">
          <button class="btn small" id="filtracionAddFilaBtn" type="button">+ Agregar fila</button>
        </div>
        <div id="filtracionStatus" style="font-family:var(--mono); font-size:12px; color:var(--muted); margin-top:10px; min-height:16px;"></div>
      </div>
      <div id="ganttFiltracionAlert" style="padding:0 20px;"></div>
      <div id="ganttFiltracionContainer" class="hidden"></div>
      <div id="ganttFiltracionCursorInfo" style="font-family:var(--mono); font-size:12px; color:var(--accent2); padding:2px 20px 0; min-height:18px;"></div>
      <div class="legend" id="ganttFiltracionLegend"></div>
      <div id="ganttFiltracionTotals" style="font-family:var(--mono); font-size:12px; color:var(--muted); padding:0 20px 14px;"></div>
    </div>
  `;

  const filtracionHost = document.getElementById("view-gantt-filtracion");
  const anchor = document.getElementById("ganttTopPanel");
  if (filtracionHost) {
    filtracionHost.appendChild(panel);
  } else if (anchor && anchor.parentNode) {
    anchor.parentNode.insertBefore(panel, anchor.nextSibling);
  } else {
    (document.querySelector(".container") || document.body).appendChild(panel);
  }

  // Sub-panel: BBTs en el tiempo (visualización dinámica, tanque por tanque).
  const bbtPanel = document.createElement("section");
  bbtPanel.id = "bbtTimelinePanel";
  bbtPanel.className = "panel";
  bbtPanel.style.marginTop = "14px";
  bbtPanel.innerHTML = `
    <div class="panel-head"><h3>BBTs en el tiempo</h3></div>
    <div class="panel-body">
      <div id="bbtTimelineAlert" style="padding:0 20px;"></div>
      <div style="display:flex; align-items:center; gap:12px; padding:8px 20px;">
        <button class="btn small" id="bbtPlayBtn" type="button">▶ Reproducir</button>
        <input type="range" id="bbtTimeSlider" min="0" max="1000" value="0" step="1" style="flex:1;" />
        <span id="bbtTimeInfo" style="font-family:var(--mono); font-size:12px; color:var(--accent2); min-width:250px; text-align:right;"></span>
      </div>
      <div id="bbtGauges" style="display:flex; flex-wrap:wrap; gap:14px; padding:6px 20px 16px;"></div>
      <div class="legend" id="bbtTimelineLegend" style="padding:0 20px 14px;"></div>
    </div>`;
  (filtracionHost || document.querySelector(".container") || document.body).appendChild(
    bbtPanel,
  );

  const bbtSlider = document.getElementById("bbtTimeSlider");
  const bbtPlayBtn = document.getElementById("bbtPlayBtn");
  let bbtPlayTimer = null;
  if (bbtSlider) {
    bbtSlider.addEventListener("input", () => bbtScrubTo(Number(bbtSlider.value)));
  }
  if (bbtPlayBtn && bbtSlider) {
    bbtPlayBtn.addEventListener("click", () => {
      if (bbtPlayTimer) {
        clearInterval(bbtPlayTimer);
        bbtPlayTimer = null;
        bbtPlayBtn.textContent = "▶ Reproducir";
        return;
      }
      const max = Number(bbtSlider.max) || 1000;
      if (Number(bbtSlider.value) >= max) bbtSlider.value = 0;
      bbtPlayBtn.textContent = "❚❚ Pausar";
      bbtPlayTimer = setInterval(() => {
        let v = Number(bbtSlider.value) + 4;
        if (v >= max) {
          v = max;
          clearInterval(bbtPlayTimer);
          bbtPlayTimer = null;
          bbtPlayBtn.textContent = "▶ Reproducir";
        }
        bbtSlider.value = v;
        bbtScrubTo(v);
      }, 90);
    });
  }

  const filtroSel = document.getElementById("filFiltro");
  const i0Input = document.getElementById("filI0");
  const flujoInput = document.getElementById("filFlujo");
  const cicloInput = document.getElementById("filCiclo");
  const cambioInput = document.getElementById("filCambioCiclo");
  const cipInput = document.getElementById("filCipLight");
  const filtroNuevoInput = document.getElementById("filFiltroNuevo");
  const restanteInput = document.getElementById("filRestanteCiclo");
  const restanteField = document.getElementById("filRestanteField");
  const desalojoInput = document.getElementById("filDesalojo");

  i0Input.value = FILTRACION_STATE.i0 || "";
  flujoInput.value = FILTRACION_STATE.flujoHLh || "";
  cicloInput.value = FILTRACION_STATE.cicloHL || "";
  desalojoInput.value = FILTRACION_STATE.desalojoHLh || "";
  filtroNuevoInput.checked = FILTRACION_STATE.filtroNuevo !== false;
  restanteInput.value = FILTRACION_STATE.restanteCicloHL || "";
  function applyFiltroNuevo() {
    restanteField.classList.toggle("hidden", filtroNuevoInput.checked);
  }
  applyFiltroNuevo();
  cambioInput.value = FILTRACION_STATE.cambioCicloH
    ? formatHMS(FILTRACION_STATE.cambioCicloH)
    : "";
  cipInput.value = FILTRACION_STATE.cipLightH
    ? formatHMS(FILTRACION_STATE.cipLightH)
    : "";

  // Vuelca al formulario los parámetros del filtro activo.
  function pintarParams() {
    flujoInput.value = FILTRACION_STATE.flujoHLh || "";
    cicloInput.value = FILTRACION_STATE.cicloHL || "";
    filtroNuevoInput.checked = FILTRACION_STATE.filtroNuevo !== false;
    restanteInput.value = FILTRACION_STATE.restanteCicloHL || "";
    cambioInput.value = FILTRACION_STATE.cambioCicloH
      ? formatHMS(FILTRACION_STATE.cambioCicloH)
      : "";
    cipInput.value = FILTRACION_STATE.cipLightH
      ? formatHMS(FILTRACION_STATE.cipLightH)
      : "";
    applyFiltroNuevo();
  }
  if (filtroSel) {
    filtroSel.value = FILTRACION_STATE.filtro || FILTROS[0];
    filtroSel.addEventListener("change", () => {
      // Se archiva lo del filtro que se deja y se trae lo del que se elige.
      guardarParamsDelFiltro();
      FILTRACION_STATE.filtro = filtroSel.value;
      cargarParamsDelFiltro(FILTRACION_STATE.filtro);
      if (!Array.isArray(FILTRACION_STATE.filas) || !FILTRACION_STATE.filas.length)
        FILTRACION_STATE.filas = [{ orden: 1, marca: "", hl: 0 }];
      pintarParams();
      // La tabla de abajo es la del filtro elegido: hay que redibujarla.
      renderFiltracionFilas();
      recomputeFiltracion();
    });
  }

  i0Input.addEventListener("change", () => {
    FILTRACION_STATE.i0 = i0Input.value;
    recomputeFiltracion();
  });
  flujoInput.addEventListener("input", () => {
    FILTRACION_STATE.flujoHLh = Number(flujoInput.value) || 0;
    recomputeFiltracion();
  });
  cicloInput.addEventListener("input", () => {
    FILTRACION_STATE.cicloHL = Number(cicloInput.value) || 0;
    recomputeFiltracion();
  });
  filtroNuevoInput.addEventListener("change", () => {
    FILTRACION_STATE.filtroNuevo = filtroNuevoInput.checked;
    applyFiltroNuevo();
    recomputeFiltracion();
  });
  restanteInput.addEventListener("input", () => {
    FILTRACION_STATE.restanteCicloHL = Number(restanteInput.value) || 0;
    recomputeFiltracion();
  });
  desalojoInput.addEventListener("input", () => {
    FILTRACION_STATE.desalojoHLh = Number(desalojoInput.value) || 0;
    recomputeFiltracion();
  });
  cambioInput.addEventListener("change", () => {
    FILTRACION_STATE.cambioCicloH = parseHMS(cambioInput.value);
    cambioInput.value = FILTRACION_STATE.cambioCicloH
      ? formatHMS(FILTRACION_STATE.cambioCicloH)
      : "";
    recomputeFiltracion();
  });
  cipInput.addEventListener("change", () => {
    FILTRACION_STATE.cipLightH = parseHMS(cipInput.value);
    cipInput.value = FILTRACION_STATE.cipLightH
      ? formatHMS(FILTRACION_STATE.cipLightH)
      : "";
    recomputeFiltracion();
  });
  document
    .getElementById("filtracionAddFilaBtn")
    .addEventListener("click", () => {
      const maxOrden = FILTRACION_STATE.filas.reduce(
        (m, f) => Math.max(m, Number(f.orden) || 0),
        0,
      );
      FILTRACION_STATE.filas.push({ orden: maxOrden + 1, marca: "", hl: 0 });
      renderFiltracionFilas();
      recomputeFiltracion();
    });

  // Ocultar/mostrar la configuración para comparar los dos Gantt uno sobre otro.
  const cfgWrap = document.getElementById("filtracionConfigWrap");
  const toggleCfgBtn = document.getElementById("filtracionToggleCfgBtn");
  function applyCfgOculta() {
    cfgWrap.classList.toggle("hidden", FILTRACION_STATE.cfgOculta);
    toggleCfgBtn.textContent = FILTRACION_STATE.cfgOculta
      ? "▸ Mostrar configuración"
      : "▾ Ocultar configuración";
  }
  toggleCfgBtn.addEventListener("click", () => {
    FILTRACION_STATE.cfgOculta = !FILTRACION_STATE.cfgOculta;
    applyCfgOculta();
    saveFiltracionState();
    // Al abrirla, traerla a la vista: si queda arriba de donde está la página,
    // se abre pero no se ve y parece que el botón no hizo nada.
    if (!FILTRACION_STATE.cfgOculta)
      cfgWrap.scrollIntoView({ block: "nearest", behavior: "smooth" });
  });
  applyCfgOculta();

  renderFiltracionFilas();
  recomputeFiltracion();
}
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initFiltracionPanel);
} else {
  initFiltracionPanel();
}

/* =========================================================================
   GANTT DE OCUPACIÓN DE TANQUES — cuándo se llena y cuándo se desocupa cada
   fermentador y cada madurador.
   Una hilera por equipo. Cada banda es una etapa (fermentación o maduración)
   con su lote; detrás de ella, rayado, el aseo de reutilización, porque un
   tanque no está disponible en el instante en que se vacía. Lo que no tiene
   banda es tiempo libre.
   ========================================================================= */
// Escala propia, más apretada que la de los otros Gantt: aquí hay una hilera por
// equipo y lo que importa es ver la ocupación de varios días de un vistazo, no
// el detalle hora a hora.
const TANQUES_PX_PER_HOUR = 9;
// Tipo de equipo que se está mirando: "todos", "FV", "SV" o "SV Pony".
let TANQUES_FILTRO = "todos";
let TANQUES_ULTIMO = null; // {assignment, weekStartRaw} para redibujar al filtrar

function renderGanttTanques(assignment, weekStartRaw) {
  const container = document.getElementById("ganttTanquesContainer");
  const legendEl = document.getElementById("ganttTanquesLegend");
  if (!container) return;
  TANQUES_ULTIMO = { assignment, weekStartRaw };
  const filas = ((assignment && assignment.rows) || []).filter(
    (r) => r.tanque && r.start instanceof Date && r.end instanceof Date,
  );
  if (!filas.length) {
    container.innerHTML =
      '<p class="empty-note">Sin asignación de tanques que mostrar.</p>';
    if (legendEl) legendEl.innerHTML = "";
    return;
  }

  // Bandas por equipo. Varios lotes de la misma marca pueden compartir un SV y
  // se solapan en el tiempo: se funden en una sola banda para que la hilera se
  // lea, sumando el volumen.
  const porEquipo = {};
  filas.forEach((r) => {
    const k = r.tanque;
    (porEquipo[k] = porEquipo[k] || []).push({
      start: r.start.getTime(),
      end: r.end.getTime(),
      etapa: (r.etapa || "").split(" · ")[1] || r.etapa || "",
      mostoId: r.mostoId,
      nombre: r.nombre,
      hL: Number(r.volumenHL) || 0,
      lotes: [`Cocimiento ${r.cocimientoNumero}`],
    });
  });
  // El equipo que ya venía ocupado en el inventario: se pinta desde el inicio
  // del eje hasta que se libera, para que se vea que no está disponible.
  const tanquesInfo = (assignment && assignment.tanks) || [];
  // La etapa la define el TIPO de equipo: un FV solo puede estar fermentando y
  // un SV (normal o de Pony) solo puede estar madurando. Que el producto venga
  // del inventario no es una etapa, es de dónde salió; eso se marca aparte con
  // el rayado de la banda y se dice en el tooltip.
  const etapaDeTipo = (tipo) =>
    tipo === "FV" ? "Fermentación" : tipo ? "Maduración" : "Ocupado";
  tanquesInfo.forEach((t) => {
    if (!t.preocupado || !t.preocupado.hasta) return;
    (porEquipo[t.equipo] = porEquipo[t.equipo] || []).push({
      start: -Infinity,
      end: t.preocupado.hasta.getTime(),
      etapa: etapaDeTipo(t.tipo),
      mostoId: t.preocupado.mostoId || null,
      nombre: "Producto en proceso",
      hL: Number(t.preocupado.hL) || 0,
      lotes: ["Del inventario"],
      inventario: true,
    });
  });

  const aseoDe = (equipo) => {
    const t = tanquesInfo.find((x) => x.equipo === equipo);
    const h = Number(t && t.aseoHoras);
    return Number.isFinite(h) && h > 0 ? h : 0;
  };

  Object.keys(porEquipo).forEach((k) => {
    const bandas = porEquipo[k].sort((a, b) => a.start - b.start);
    const fus = [];
    bandas.forEach((b) => {
      const prev = fus[fus.length - 1];
      // Se funden solo bandas del mismo mosto, la misma etapa y el mismo origen:
      // si no, una del inventario se tragaría a una programada y la banda
      // quedaría rayada de más (o de menos).
      if (
        prev &&
        prev.etapa === b.etapa &&
        prev.mostoId === b.mostoId &&
        !!prev.inventario === !!b.inventario &&
        b.start <= prev.end
      ) {
        prev.end = Math.max(prev.end, b.end);
        prev.hL += b.hL;
        prev.lotes = prev.lotes.concat(b.lotes);
      } else {
        fus.push({ ...b });
      }
    });
    porEquipo[k] = fus;
  });

  // Orden de las hileras: primero los equipos que reciben producción de esta
  // programación —que son los que interesa mirar—, y después los que solo
  // aparecen porque venían ocupados del inventario. Dentro de cada grupo, FV,
  // luego SV y SV Pony.
  const ordenTipo = { FV: 0, SV: 1, "SV Pony": 2 };
  const tieneProduccion = (equipo) =>
    porEquipo[equipo].some((b) => !b.inventario);
  const tipoDe = (equipo) => {
    const t = tanquesInfo.find((x) => x.equipo === equipo);
    return (t && t.tipo) || "";
  };
  // Manda el TIPO de equipo, para que los grupos salgan seguidos y el rótulo de
  // "Fermentadores" / "Maduradores" aparezca una sola vez. Dentro de cada grupo
  // van primero los que reciben producción de esta programación, que son los que
  // interesa mirar, y después los que solo aparecen porque venían ocupados.
  const todosLosEquipos = Object.keys(porEquipo).sort((a, b) => {
    const oa = ordenTipo[tipoDe(a)] ?? 9;
    const ob = ordenTipo[tipoDe(b)] ?? 9;
    const pa = tieneProduccion(a) ? 0 : 1;
    const pb = tieneProduccion(b) ? 0 : 1;
    return oa - ob || pa - pb || String(a).localeCompare(String(b), "es");
  });
  // Botonera de tipo de equipo. Se cuenta sobre TODOS, no sobre lo filtrado,
  // para que los números no cambien al moverse entre pestañas.
  const filtroEl = document.getElementById("ganttTanquesFiltro");
  if (filtroEl) {
    const cuenta = (tipo) =>
      tipo === "todos"
        ? todosLosEquipos.length
        : todosLosEquipos.filter((e) => tipoDe(e) === tipo).length;
    filtroEl.innerHTML = ["todos", "FV", "SV", "SV Pony"]
      .map((tipo) => {
        const n = cuenta(tipo);
        const etiqueta = tipo === "todos" ? "Todos" : tipo;
        return `<button data-tipo-equipo="${escapeHtml(tipo)}" class="${TANQUES_FILTRO === tipo ? "active" : ""}"${n ? "" : " disabled"}>${etiqueta} (${n})</button>`;
      })
      .join("");
    filtroEl.querySelectorAll("[data-tipo-equipo]").forEach((b) =>
      b.addEventListener("click", () => {
        TANQUES_FILTRO = b.dataset.tipoEquipo;
        if (TANQUES_ULTIMO)
          renderGanttTanques(
            TANQUES_ULTIMO.assignment,
            TANQUES_ULTIMO.weekStartRaw,
          );
      }),
    );
  }
  const equipos =
    TANQUES_FILTRO === "todos"
      ? todosLosEquipos
      : todosLosEquipos.filter((e) => tipoDe(e) === TANQUES_FILTRO);
  if (!equipos.length) {
    container.innerHTML =
      '<p class="empty-note">Ningún equipo de este tipo se usa ni está ocupado.</p>';
    if (legendEl) legendEl.innerHTML = "";
    return;
  }

  // Eje: mismo criterio que el Gantt de cocina, para poder compararlos.
  const weekStart =
    weekStartRaw instanceof Date && !isNaN(weekStartRaw.getTime())
      ? new Date(
          Date.UTC(
            weekStartRaw.getUTCFullYear(),
            weekStartRaw.getUTCMonth(),
            weekStartRaw.getUTCDate(),
          ),
        )
      : new Date(Math.min(...filas.map((r) => r.start.getTime())));
  const primero = Math.min(...filas.map((r) => r.start.getTime()));
  const ultimo = Math.max(
    ...filas.map((r) => r.end.getTime() + aseoDe(r.tanque) * 3600000),
  );
  // Calendario real: medianoche del primer día que hay que mostrar.
  const rangeStart = medianochePlanta(Math.min(primero, weekStart.getTime()));
  const totalHours = Math.max(
    24,
    Math.ceil((ultimo - rangeStart.getTime()) / 3600000),
  );
  const totalDays = Math.ceil(totalHours / 24);
  const dayWidth = 24 * TANQUES_PX_PER_HOUR;
  const totalWidth = totalDays * dayWidth;
  const labelWidth = 76;
  const x = (ms) =>
    ((ms - rangeStart.getTime()) / 3600000) * TANQUES_PX_PER_HOUR;

  let dayHeaderHtml =
    '<div class="lane-label" style="background:var(--bg2); border-right:1px solid var(--line);"></div>';
  for (let d = 0; d < totalDays; d++) {
    dayHeaderHtml += `<div class="day-cell" style="width:${dayWidth}px;"><b>${fmtDate(addDays(rangeStart, d))}</b></div>`;
  }
  let dayLinesHtml = "";
  for (let d = 1; d < totalDays; d++) {
    dayLinesHtml += `<div class="day-line" style="left:${d * dayWidth}px;"></div>`;
  }

  const nf = (v) => Math.round(v).toLocaleString("es-CO");
  // El color es el del MOSTO, el mismo de toda la interfaz, para que una marca
  // se reconozca igual aquí que en el Gantt de cocina o en el de envasado. La
  // etapa se distingue por el texto de la banda y por la hilera en la que está.
  const nombreDeMosto = (id) =>
    (MOSTO_CATALOG.find((m) => m.id === id) || {}).nombre || id || "Ocupado";
  const proximasLiberaciones = [];
  const lanes = equipos
    .map((equipo) => {
      const t = tanquesInfo.find((z) => z.equipo === equipo);
      const cap = t && t.capacidadHL ? `${nf(t.capacidadHL)} hL` : "";
      const tipo = tipoDe(equipo);
      const aseoH = aseoDe(equipo);
      let bloques = "";
      // Se recorre la hilera de principio a fin emitiendo los tramos ocupados y,
      // entre ellos, los tramos LIBRES: el hueco en blanco no dice nada, la
      // banda "Libre" sí dice desde cuándo y hasta cuándo se puede usar.
      let cursor = rangeStart.getTime();
      const bandaLibre = (desde, hasta) => {
        const w = x(hasta) - x(desde);
        if (w < 6) return;
        const horas = (hasta - desde) / 3600000;
        bloques += `<div class="block libre" style="left:${x(desde)}px; width:${w}px;" title="${escapeHtml(
          `${equipo} · libre\n${fmtDateTime(new Date(desde))} → ${fmtDateTime(new Date(hasta))} (${fmtDuration(hasta - desde)})`,
        )}">${w >= 46 ? `<b>Libre${w >= 120 ? ` · ${Math.round(horas)} h` : ""}</b>` : ""}</div>`;
      };
      porEquipo[equipo].forEach((b) => {
        const ini = Math.max(b.start, rangeStart.getTime());
        if (ini > cursor) bandaLibre(cursor, ini);
        const left = x(ini);
        const width = Math.max(4, x(b.end) - left);
        const bg = b.mostoId ? colorForMosto(b.mostoId) : "#9aa0a6";
        const dur = fmtDuration(b.end - ini);
        const disponible = b.end + aseoH * 3600000;
        const tip = [
          `${equipo}${tipo ? " · " + tipo : ""}${cap ? " · " + cap : ""}`,
          `${b.etapa}${b.inventario ? " (ya venía ocupado en el inventario)" : ""}`,
          `${b.nombre}${b.hL ? " · " + nf(b.hL) + " hL" : ""}`,
          `${fmtDateTime(new Date(ini))} → ${fmtDateTime(new Date(b.end))} (${dur})`,
          `Se desocupa el ${fmtDateTime(new Date(b.end))}`,
          aseoH
            ? `Disponible tras el aseo el ${fmtDateTime(new Date(disponible))}`
            : null,
        ]
          .filter(Boolean)
          .join("\n");
        const estilo = b.inventario
          ? `background:repeating-linear-gradient(45deg, ${bg}, ${bg} 5px, ${bg}99 5px, ${bg}99 10px);`
          : `background:${bg};`;
        // Dentro de la banda: DE QUÉ está ocupado y cuántos hL arriba, y CUÁNDO
        // se desocupa abajo. Si la banda es angosta se va recortando: primero se
        // cae la hora de salida, luego los hL, y al final no cabe ni el texto.
        const marca = b.inventario
          ? b.mostoId
            ? nombreDeMosto(b.mostoId)
            : "Ocupado"
          : b.nombre || b.etapa;
        const hlTxt = b.hL > 0 ? ` · ${nf(b.hL)} hL` : "";
        const salida = `sale ${fmtDateTime(new Date(b.end))}`;
        const interior =
          width >= 132
            ? `<b>${escapeHtml(marca + hlTxt)}</b><span>${escapeHtml(salida)}</span>`
            : width >= 78
              ? `<b>${escapeHtml(marca + hlTxt)}</b>`
              : width >= 36
                ? `<b>${escapeHtml(marca)}</b>`
                : "";
        bloques += `<div class="block" style="left:${left}px; width:${width}px; ${estilo}" title="${escapeHtml(tip)}">${interior}</div>`;
        cursor = b.end;
        // Aseo de reutilización: el equipo tampoco está libre aquí.
        if (aseoH > 0) {
          const aWidth = Math.max(3, aseoH * TANQUES_PX_PER_HOUR);
          bloques += `<div class="block changeover" style="left:${x(b.end)}px; width:${aWidth}px;" title="${escapeHtml(
            `${equipo} · aseo de reutilización · ${fmtDateTime(new Date(b.end))} → ${fmtDateTime(new Date(disponible))}`,
          )}"><b>🧽</b></div>`;
          cursor = disponible;
        }
        proximasLiberaciones.push({
          equipo,
          tipo,
          etapa: b.etapa,
          ocupadoCon: marca,
          hL: b.hL,
          seDesocupa: b.end,
          disponible,
        });
      });
      if (cursor < ultimo) bandaLibre(cursor, ultimo);
      return `<div class="gantt-row">
        <div class="lane-label" title="${escapeHtml(equipo + (tipo ? " · " + tipo : "") + (cap ? " · " + cap : ""))}">${escapeHtml(equipo)}${cap ? `<small>${cap}</small>` : ""}</div>
        <div class="lane-track" style="width:${totalWidth}px;">
          <div class="day-lines" style="left:0; width:${totalWidth}px;">${dayLinesHtml}</div>
          ${bloques}
        </div>
      </div>`;
    })
    .join("__CORTE__");

  // Los equipos van agrupados —fermentadores primero, luego maduradores— con un
  // rótulo entre medio, para no leer 41 hileras seguidas sin saber dónde
  // termina una cosa y empieza la otra.
  const lanesPorGrupo = lanes.split("__CORTE__");
  let lanesHtml = "";
  let grupoActual = null;
  equipos.forEach((equipo, i) => {
    const tipo = tipoDe(equipo) || "Otros";
    if (tipo !== grupoActual) {
      const cuantos = equipos.filter((e) => (tipoDe(e) || "Otros") === tipo).length;
      lanesHtml += `<div class="gantt-grupo" style="width:${labelWidth + totalWidth}px;">${escapeHtml(tipo === "FV" ? "Fermentadores" : tipo === "SV" ? "Maduradores" : tipo === "SV Pony" ? "Maduradores de Pony" : tipo)} · ${cuantos}</div>`;
      grupoActual = tipo;
    }
    lanesHtml += lanesPorGrupo[i];
  });

  // La fila es baja y son muchas: se limita la altura y se desplaza por dentro,
  // con el encabezado de días fijo arriba.
  container.innerHTML = `
    <div id="ganttTanquesScroll" class="gantt-compacto" style="overflow:auto; max-height:440px; padding:0 0 12px;">
      <div style="position:relative; width:${labelWidth + totalWidth}px;">
        <div class="day-header" style="position:sticky; top:0; z-index:6;">${dayHeaderHtml}</div>
        ${lanesHtml}
      </div>
    </div>`;

  if (legendEl) {
    const usados = {};
    filas.forEach((r) => {
      if (r.mostoId) usados[r.mostoId] = true;
    });
    legendEl.innerHTML =
      MOSTO_CATALOG.filter((m) => usados[m.id])
        .map(
          (m) =>
            `<div class="item"><span class="sw" style="background:${colorForMosto(m.id)}"></span>${escapeHtml(m.nombre)}</div>`,
        )
        .join("") +
      `<div class="item"><span class="sw" style="background:repeating-linear-gradient(45deg,#9aa0a6,#9aa0a6 3px,#9aa0a699 3px,#9aa0a699 6px);"></span>Ya ocupado al I0 (inventario)</div>` +
      `<div class="item"><span class="sw" style="background:repeating-linear-gradient(45deg,var(--changeover-c1),var(--changeover-c1) 3px,var(--changeover-c2) 3px,var(--changeover-c2) 6px);"></span>Aseo de reutilización</div>` +
      `<div class="item"><span class="sw" style="background:var(--panel2); border:1px dashed var(--line);"></span>Libre</div>`;
  }

  renderTanquesProximosALiberar(proximasLiberaciones);
}

/* Tabla "próximos a liberar": qué se desocupa primero, con qué está ocupado y
   desde cuándo se puede volver a cargar (que es después del aseo, no al
   vaciarse). Se queda con la última salida de cada equipo. */
function renderTanquesProximosALiberar(lista) {
  const wrap = document.getElementById("tanquesProximosWrap");
  if (!wrap) return;
  const i0 = (typeof getI0Date === "function" && getI0Date()) || ahoraPlanta();
  const ultimaDe = {};
  (lista || []).forEach((x) => {
    const prev = ultimaDe[x.equipo];
    if (!prev || x.seDesocupa > prev.seDesocupa) ultimaDe[x.equipo] = x;
  });
  const filas = Object.values(ultimaDe)
    .filter((x) => x.disponible >= i0.getTime())
    .sort((a, b) => a.seDesocupa - b.seDesocupa)
    .slice(0, 12);
  if (!filas.length) {
    wrap.innerHTML =
      '<p class="empty-note">Ningún equipo se libera dentro del rango programado.</p>';
    return;
  }
  const nf = (v) => Math.round(v).toLocaleString("es-CO");
  const rows = filas
    .map((x) => {
      const horas = (x.seDesocupa - i0.getTime()) / 3600000;
      const cls = horas <= 24 ? "ok" : horas <= 72 ? "warn" : "";
      const cuando =
        horas <= 0
          ? "Ya libre"
          : horas < 24
            ? `En ${Math.round(horas)} h`
            : `En ${Math.round(horas / 24)} d`;
      return `<tr>
        <td><b>${escapeHtml(x.equipo)}</b><span style="color:var(--muted); font-size:10.5px; display:block;">${escapeHtml(x.tipo || "")}</span></td>
        <td>${escapeHtml(x.ocupadoCon)}${x.hL ? `<span style="color:var(--muted); font-size:10.5px; display:block;">${nf(x.hL)} hL</span>` : ""}</td>
        <td>${escapeHtml(x.etapa)}</td>
        <td>${fmtDateTime(new Date(x.seDesocupa))}</td>
        <td>${fmtDateTime(new Date(x.disponible))}</td>
        <td><span class="tag ${cls}">${cuando}</span></td>
      </tr>`;
    })
    .join("");
  wrap.innerHTML = `<table><thead><tr>
      <th>Equipo</th><th>Ocupado con</th><th>Etapa</th><th>Se desocupa</th>
      <th title="Después del aseo de reutilización, que es cuando de verdad se puede volver a cargar.">Disponible</th><th></th>
    </tr></thead><tbody>${rows}</tbody></table>`;
}

// Al subir o cambiar el Programa de cocinas (u otro archivo), la fila COCINAS
// del Gantt se vuelve a dibujar con los datos nuevos.
let GANTT_COC_FIRMA = "";
document.addEventListener("tminus:datos", () => {
  const f = fuenteCocinasGantt();
  const firma = f.tipo + "|" + f.cocs.length + "|" + (f.cocs.length ? f.cocs[0].a + "|" + f.cocs[f.cocs.length - 1].z : "");
  if (firma === GANTT_COC_FIRMA) return;
  GANTT_COC_FIRMA = firma;
  if (typeof GANTT_ENV_ARGS !== "undefined" && GANTT_ENV_ARGS && typeof redibujarGanttEnvasado === "function")
    try {
      redibujarGanttEnvasado();
    } catch (e) {
      console.error(e);
    }
});
