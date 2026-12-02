(function () {
  const form = document.getElementById("form-subida");
  const archivo = document.getElementById("archivo");
  const nombre = document.getElementById("nombre");
  const boton = document.getElementById("boton-enviar");
  const mensaje = document.getElementById("mensaje");
  const resumen = document.getElementById("resumen");
  const progreso = document.getElementById("progreso");
  const barra = document.getElementById("barra");

  const MAX_FOTOS = 40;
  const TIPOS = ["image/jpeg", "image/png", "image/webp"];
  let seleccion = [];

  function mostrar(texto, tipo) {
    mensaje.textContent = texto;
    mensaje.className = "mensaje " + (tipo || "");
  }

  function cargarImagen(file) {
    return new Promise((resolver, rechazar) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolver(img); };
      img.onerror = () => { URL.revokeObjectURL(url); rechazar(new Error("no pudimos leer la imagen")); };
      img.src = url;
    });
  }

  // Reduce la foto en el navegador y devuelve también sus dimensiones (para respetar su proporción)
  async function comprimir(file) {
    const img = await cargarImagen(file);
    const escala = Math.min(1, 1600 / Math.max(img.width, img.height));
    const ancho = Math.round(img.width * escala);
    const alto = Math.round(img.height * escala);
    const canvas = document.createElement("canvas");
    canvas.width = ancho;
    canvas.height = alto;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, ancho, alto);
    ctx.drawImage(img, 0, 0, ancho, alto);
    return { imagen: canvas.toDataURL("image/jpeg", 0.85), ancho, alto };
  }

  archivo.addEventListener("change", () => {
    const todos = Array.from(archivo.files || []);
    const validos = todos.filter((f) => TIPOS.includes(f.type));
    mostrar("");

    if (validos.length !== todos.length) {
      mostrar("Algunos archivos no son JPG, PNG o WEBP y no se van a subir.", "error");
    }
    if (validos.length > MAX_FOTOS) {
      mostrar("Podés subir hasta " + MAX_FOTOS + " fotos por vez. Se tomaron las primeras " + MAX_FOTOS + ".", "error");
    }

    seleccion = validos.slice(0, MAX_FOTOS);
    resumen.textContent = seleccion.length
      ? seleccion.length + (seleccion.length === 1 ? " foto lista para enviar" : " fotos listas para enviar")
      : "";
    boton.disabled = seleccion.length === 0;
  });

  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (seleccion.length === 0) {
      mostrar("Primero elegí una o más fotos.", "error");
      return;
    }

    boton.disabled = true;
    archivo.disabled = true;
    progreso.classList.remove("oculto");
    barra.style.width = "0%";

    const total = seleccion.length;
    let enviadas = 0;
    const fallidas = [];

    for (let i = 0; i < total; i++) {
      mostrar("Enviando " + (i + 1) + " de " + total + "…");
      try {
        const foto = await comprimir(seleccion[i]);
        await TPR.api("/api/subir", {
          metodo: "POST",
          cuerpo: {
            imagen: foto.imagen,
            ancho: foto.ancho,
            alto: foto.alto,
            nombre: nombre.value.trim(),
          },
        });
        enviadas++;
      } catch (e) {
        fallidas.push(seleccion[i].name + " (" + e.message + ")");
      }
      barra.style.width = Math.round(((i + 1) / total) * 100) + "%";
    }

    if (fallidas.length === 0) {
      mostrar("¡Listo! Enviamos " + enviadas + (enviadas === 1 ? " foto" : " fotos") + ". Van a ser revisadas antes de proyectarse.", "ok");
    } else {
      mostrar("Se enviaron " + enviadas + " de " + total + ". No se pudieron subir: " + fallidas.join(", "), "error");
    }

    // Limpia el formulario para una nueva tanda
    form.reset();
    seleccion = [];
    resumen.textContent = "";
    archivo.disabled = false;
    boton.disabled = true;
    setTimeout(() => progreso.classList.add("oculto"), 1500);
  });
})();
