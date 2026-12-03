(function () {
  const CLAVE_TOKEN = "tpr_token_presentador";
  const LOGO_SRC = "/assets/logo-blanco.png";
  const ACTUALIZAR_MS = 20000;        // cada cuánto se buscan fotos nuevas aprobadas
  const FILAS = 2;                    // dos filas que ocupan toda la pantalla
  const LLENO = 0.92;                 // cada foto ocupa este % del alto de su fila
  const MAX_ANCHO_FRAC = 0.45;        // ninguna foto ocupa más del 45% del ancho
  const GAP = 40;                     // espacio entre fotos de una misma fila (px)
  const VEL_MIN = 50, VEL_MAX = 100;  // velocidad en px por segundo
  const ENTRADA_MS = 700;             // cada cuánto puede entrar una foto nueva
  const LOGO_MIN_MS = 45000;          // el logo aparece entre 45 y 90 segundos
  const LOGO_MAX_MS = 90000;
  const MAX_ITEMS = 24;
  const AR_POR_DEFECTO = 0.8;         // proporción 4:5 si la foto no tiene dimensiones guardadas

  const vistaLogin = document.getElementById("vista-login");
  const vistaPanel = document.getElementById("vista-panel");
  const formLogin = document.getElementById("form-login");
  const inputPassword = document.getElementById("password");
  const mensajeLogin = document.getElementById("mensaje-login");
  const contador = document.getElementById("contador");
  const estado = document.getElementById("estado");
  const escenario = document.getElementById("escenario");

  let token = sessionStorage.getItem(CLAVE_TOKEN);
  let aprobadas = [];        // [{id, url, ar}] fotos aprobadas
  let cola = [];             // fotos pendientes de mostrar en esta vuelta
  let filas = [];            // [{i, dir, items}] cada fila con sus elementos
  let W = 0, H = 0;
  let presentando = false;
  let rafId = 0, ultimoT = 0;
  let ultimaEntrada = 0, ultimoLogoT = 0;
  let proximoLogoMs = 0;
  let temporizadores = [];
  let wakeLock = null;

  function avisar(texto, tipo) {
    estado.textContent = texto;
    estado.className = "mensaje " + (tipo || "");
  }

  function mostrarPanel(mostrar) {
    vistaLogin.classList.toggle("oculto", mostrar);
    vistaPanel.classList.toggle("oculto", !mostrar);
  }

  function cerrarSesion(mensaje) {
    detener();
    token = null;
    sessionStorage.removeItem(CLAVE_TOKEN);
    aprobadas = [];
    mostrarPanel(false);
    mensajeLogin.textContent = mensaje || "";
  }

  // ---------- Datos ----------
  async function cargarFotos() {
    if (!token) return;
    try {
      const r = await TPR.api("/api/fotos-aprobadas", { token });
      aprobadas = (r.fotos || []).map((f) => ({
        id: f.id,
        url: f.url,
        ar: f.ar || AR_POR_DEFECTO,
      }));
      cola = []; // así las fotos nuevas entran en la siguiente vuelta
      contador.textContent = aprobadas.length;
      actualizarMensajeVacio();
    } catch (e) {
      if (e.status === 401) return cerrarSesion("Tu sesión venció. Volvé a ingresar.");
      avisar("No pudimos actualizar las fotos. Reintentando…", "error");
    }
  }

  // Devuelve la próxima foto sin sacarla de la cola (se saca recién cuando entra)
  function proximaFoto() {
    if (!cola.length) cola = TPR.barajar(aprobadas.slice());
    return cola[0];
  }

  // ---------- Tamaños ----------
  // La foto llena el alto de su fila; el ancho sale de su proporción, así nunca se recorta
  function tamanoFoto(ar) {
    const alturaFila = H / FILAS;
    let h = alturaFila * LLENO;
    let w = h * ar;
    const maxW = W * MAX_ANCHO_FRAC;
    if (w > maxW) { w = maxW; h = w / ar; }
    return { w, h };
  }

  function tamanoLogo() {
    const h = (H / FILAS) * 0.8;
    return { w: h * 2.2, h };
  }

  function hayLogoEnPantalla() {
    return filas.some((f) => f.items.some((i) => i.esLogo));
  }

  function activos() {
    return filas.reduce((n, f) => n + f.items.length, 0);
  }

  // ¿Se puede agregar un elemento al borde de entrada de la fila sin pegarse al que ya está?
  function hayLugar(fila) {
    if (!fila.items.length) return true;
    if (fila.dir > 0) return Math.min(...fila.items.map((i) => i.x)) >= GAP;
    return Math.max(...fila.items.map((i) => i.x + i.w)) <= W - GAP;
  }

  function crearItem(fila, x, esLogo, foto, d) {
    const el = document.createElement("div");
    if (esLogo) {
      el.className = "item logo";
      el.style.fontSize = d.h * 0.1 + "px";
      el.innerHTML = '<img src="' + LOGO_SRC + '" alt="TPR"><span>Un socio en quien confiar</span>';
    } else {
      el.className = "item";
      const img = document.createElement("img");
      img.src = foto.url;
      img.alt = "";
      el.appendChild(img);
    }
    el.style.width = d.w + "px";
    el.style.height = d.h + "px";
    const y = fila.i * (H / FILAS) + (H / FILAS - d.h) / 2;
    el.style.transform = "translate3d(" + x + "px," + y + "px,0)";
    escenario.appendChild(el);
    const item = { el, x, y, w: d.w, h: d.h, esLogo, v: 0 };
    fila.items.push(item);
    return item;
  }

  function entrar(ahora) {
    if (activos() >= MAX_ITEMS) return;
    const esLogo = ahora - ultimoLogoT >= proximoLogoMs && !hayLogoEnPantalla();
    let foto = null, d;
    if (esLogo) {
      d = tamanoLogo();
    } else {
      if (!aprobadas.length) return;
      foto = proximaFoto();
      d = tamanoFoto(foto.ar);
    }
    // Busca una fila libre, empezando por una al azar
    const orden = TPR.barajar(filas.slice());
    const fila = orden.find(hayLugar);
    if (!fila) return; // no hay lugar ahora: se reintenta en el próximo ciclo
    const x = fila.dir > 0 ? -d.w : W;
    const item = crearItem(fila, x, esLogo, foto, d);
    item.v = (VEL_MIN + Math.random() * (VEL_MAX - VEL_MIN)) * fila.dir;
    if (esLogo) {
      ultimoLogoT = ahora;
      proximoLogoMs = LOGO_MIN_MS + Math.random() * (LOGO_MAX_MS - LOGO_MIN_MS);
    } else {
      cola.shift();
    }
    ultimaEntrada = ahora;
  }

  // Mueve los elementos y evita que una foto más rápida alcance a la de adelante
  function avanzar(dt) {
    for (const fila of filas) {
      for (const it of fila.items) it.x += it.v * dt;
      const delanteOrden = fila.items.slice().sort((p, q) => (q.x - p.x) * fila.dir);
      for (let k = 1; k < delanteOrden.length; k++) {
        const atras = delanteOrden[k], delante = delanteOrden[k - 1];
        if (fila.dir > 0) {
          const max = delante.x - GAP - atras.w;
          if (atras.x > max) { atras.x = max; atras.v = delante.v; }
        } else {
          const min = delante.x + delante.w + GAP;
          if (atras.x < min) { atras.x = min; atras.v = delante.v; }
        }
      }
      fila.items = fila.items.filter((it) => {
        const fuera = fila.dir > 0 ? it.x > W + 30 : it.x + it.w < -30;
        if (fuera) it.el.remove();
        return !fuera;
      });
      for (const it of fila.items) {
        it.el.style.transform = "translate3d(" + it.x.toFixed(1) + "px," + it.y + "px,0)";
      }
    }
  }

  function paso(dt, ahora) {
    avanzar(dt);
    if (ahora - ultimaEntrada >= ENTRADA_MS) entrar(ahora);
  }

  function montar() {
    W = escenario.clientWidth;
    H = escenario.clientHeight;
    escenario.querySelectorAll(".item").forEach((e) => e.remove());
    filas = [];
    for (let i = 0; i < FILAS; i++) {
      filas.push({ i, dir: i % 2 === 0 ? 1 : -1, items: [] });
    }
    // Precalentado: simula unos 40 segundos para que las filas estén llenas al empezar
    let virtual = 0;
    ultimoLogoT = 0;
    ultimaEntrada = 0;
    proximoLogoMs = LOGO_MIN_MS + Math.random() * (LOGO_MAX_MS - LOGO_MIN_MS);
    for (let s = 0; s < 400; s++) {
      virtual += 100;
      paso(0.1, virtual);
    }
    const ahora = performance.now();
    ultimoLogoT = ahora;
    ultimaEntrada = ahora;
    actualizarMensajeVacio();
  }

  function actualizarMensajeVacio() {
    let msg = escenario.querySelector(".sin-fotos");
    if (presentando && aprobadas.length === 0) {
      if (!msg) {
        msg = document.createElement("div");
        msg.className = "sin-fotos";
        msg.innerHTML = "Todavía no hay fotos aprobadas.<br>Van a aparecer acá apenas se aprueben.";
        escenario.appendChild(msg);
      }
    } else if (msg) {
      msg.remove();
    }
  }

  function frame(t) {
    const dt = Math.min(0.05, (t - ultimoT) / 1000);
    ultimoT = t;
    paso(dt, performance.now());
    rafId = requestAnimationFrame(frame);
  }

  // ---------- Presentación ----------
  async function iniciar() {
    presentando = true;
    escenario.classList.remove("oculto");
    try {
      if (escenario.requestFullscreen) await escenario.requestFullscreen();
    } catch (e) { /* si no se permite pantalla completa, igual se muestra el escenario */ }

    try {
      if ("wakeLock" in navigator) wakeLock = await navigator.wakeLock.request("screen");
    } catch (e) { /* opcional */ }

    await cargarFotos();
    montar();

    ultimoT = performance.now();
    rafId = requestAnimationFrame(frame);
    temporizadores.push(setInterval(cargarFotos, ACTUALIZAR_MS));
  }

  function detener() {
    presentando = false;
    cancelAnimationFrame(rafId);
    temporizadores.forEach((t) => clearInterval(t));
    temporizadores = [];
    filas = [];
    escenario.querySelectorAll(".item, .sin-fotos").forEach((e) => e.remove());
    escenario.classList.add("oculto");
    if (wakeLock) { try { wakeLock.release(); } catch (e) {} wakeLock = null; }
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  }

  // ---------- Eventos ----------
  formLogin.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    mensajeLogin.textContent = "";
    const boton = document.getElementById("boton-login");
    boton.disabled = true;
    try {
      const r = await TPR.api("/api/login", { metodo: "POST", cuerpo: { rol: "presentador", password: inputPassword.value } });
      token = r.token;
      sessionStorage.setItem(CLAVE_TOKEN, token);
      inputPassword.value = "";
      mostrarPanel(true);
      cargarFotos();
    } catch (e) {
      mensajeLogin.textContent = e.message;
    } finally {
      boton.disabled = false;
    }
  });

  document.getElementById("boton-iniciar").addEventListener("click", iniciar);
  document.getElementById("boton-salir-escenario").addEventListener("click", detener);
  document.getElementById("boton-salir-sesion").addEventListener("click", () => cerrarSesion(""));

  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && presentando) detener();
  });

  // Si se sale de pantalla completa con el navegador, se cierra la presentación
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement && presentando) detener();
  });

  let redimensionTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(redimensionTimer);
    redimensionTimer = setTimeout(() => {
      if (presentando) montar();
    }, 250);
  });

  // El contador del panel se actualiza solo cuando no se está presentando
  setInterval(() => { if (token && !presentando) cargarFotos(); }, ACTUALIZAR_MS);

  // Arranque
  if (token) {
    mostrarPanel(true);
    cargarFotos();
  } else {
    mostrarPanel(false);
  }
})();
