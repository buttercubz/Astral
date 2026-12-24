# La interfaz

Una página en React que se sirve desde el propio Astral. Usa `/v1` para conversar, como cualquier otra app, y `/app` para lo suyo.

**La idea:** una civilización avanzada que viene de las estrellas creó Astral como un regalo para la humanidad. De ahí salen el viaje de llegada, las constelaciones y la escritura de los títulos.

## Qué se puede hacer

- **Conversar**, con respuesta en directo que se puede parar. Editar un mensaje, repetir una respuesta o repetirla con otro modelo abre una rama; lo anterior no se pierde. **Si se cierra la página, se bloquea el móvil o se corta la conexión, la respuesta sigue** y se guarda: al volver se ve por donde vaya, o entera. Solo la para el botón «Parar», o borrar el chat.
- **Elegir quién contesta y cuánto piensa**, o dejarlo en Auto. Siempre se ve quién contestó y por qué, y a cuántos tokens por segundo escribió: cuenta lo que pensó, y no lo que tardó en cargar, leer o buscar. El razonamiento está plegado, también mientras piensa, y se abre con un toque; los pasos (buscar, leer, crear) quedan a la vista.
- **Adjuntar** imágenes, PDF, Word, Excel, texto y código, también arrastrando. Si no leyó uno entero, la respuesta dice al pie qué parte leyó.
- **Crear y cambiar imágenes:** desde el inicio, desde «+» o escribiéndolo. El inicio enseña solo lo que hay instalado; en «+», lo que falta sale apagado. Si se entiende por cómo empieza el mensaje, sale una marca en la caja que se quita con un toque. Si pinta FLUX 3, al lado se elige la [calidad](imagen-voz.md#quién-pinta).
- **Buscar en internet:** desde «+», o escribiéndolo («busca en internet…»), sale la marca «Internet» y ese mensaje busca siempre. En Ajustes → Internet se elige si además busca por su cuenta.
- **[Bóveda](herramientas.md#la-bóveda):** se arrastran los archivos y se ve cómo va cada uno. Se reparten en bibliotecas, y lo que se añade con una elegida va a ella. Cada documento se abre con lo que Astral ha entendido de él: los PDF por páginas, y las grabaciones con su texto, que lleva al momento en que se dice. Para preguntar, en «+» se eligen una biblioteca, varias o toda la bóveda, y quedan en el mensaje como los adjuntos.
- **Dictar, enviar notas de voz y conversar hablando.** Reconoce si le hablas en español o en inglés, y contesta en lo mismo.
- **Ver los archivos** de la conversación, ordenados por tipo, y las imágenes en grande.
- **Títulos:** los pone Corvus a partir del primer mensaje.
- **Buscar** en todas las conversaciones, fijarlas y ordenarlas por fecha o a mano.
- **Ver la memoria** y cargar o descargar modelos. El **Oráculo**, que es quien busca en la bóveda por significado, sale solo mientras está cargado y no cuenta en el total, porque no usa la gráfica.
- **Ajustes:** claro u oscuro, español o inglés, qué modelos se ven, sonidos, el viaje al abrir, la búsqueda en internet con su clave y lo gastado en el mes, y quién pinta las imágenes, para elegirlo, descargarlo o borrarlo.
- **Ocultar modelos:** el que se quita en Ajustes no sale al elegir, ni en las órdenes, ni su constelación en el cielo; en la memoria, solo mientras esté cargado. Auto sigue contando con los cuatro, y la API también.
- **Ajustes avanzados:** una página por constelación, con el modelo que usa y todos sus [parámetros](modelos.md#parámetros-de-cada-modelo).

| Atajo | |
|---|---|
| ⌘K | buscar y órdenes rápidas |
| ⌘⇧O | conversación nueva |
| ⇧↵ | línea nueva |
| Esc | parar |

En Windows y Linux, Ctrl en vez de ⌘.

## Cómo está hecha

| | |
|---|---|
| `desk.ts` | lo que la página sabe y hace. Los componentes solo lo enseñan |
| `api.ts` | todo lo que pide a Astral |
| `strings.ts` | los textos, en español y en inglés |
| `app.tsx`, `sidebar.tsx`, `composer.tsx`, `conversation.tsx` | la página, la barra lateral, la caja y la conversación |
| `picks.tsx`, `dock.tsx`, `figure.tsx` | elegir modelo y esfuerzo, y las constelaciones como iconos |
| `memory.tsx`, `settings.tsx`, `painters.tsx`, `advanced.tsx`, `files.tsx` | los paneles |
| `pictures.tsx`, `gallery.tsx`, `video.tsx`, `note.tsx` | imágenes, el visor, los vídeos de antes y notas de voz |
| `guess.ts`, `make.ts` | entender que se pide una imagen o audio, y cómo se enseña |
| `voice.tsx`, `voice/` | [hablar](imagen-voz.md#cómo-escucha-la-página): oír, trocear, decir y llevar el turno |
| `universe.tsx`, `universe/`, `stars.ts` | el cielo |
| `window.tsx` | lo que solo pasa en la ventana de la app: guardar, moverla y el clic derecho |
| `inscription.tsx`, `sounds.tsx` | la escritura y los sonidos |

- **React 19, Tailwind 4 y `deno bundle`.** Sin Node ni Vite. La página compilada son un script, una hoja de estilos y tres letras: nada se carga de fuera.
- **Los componentes de beUI, Panelo UI y OpenSource UI están copiados** en `ui/components` y `ui/lib`, no instalados, y se han adaptado. Sus licencias, en [THIRD_PARTY.md](../THIRD_PARTY.md).
- **Las respuestas se enseñan con [markdown.tsx](../ui/astral/markdown.tsx)**, como elementos y nunca como HTML. Las fórmulas en LaTeX (`$…$`, `\(…\)`, `$$…$$` y `\[…\]`) las convierte Temml en MathML y las dibuja el navegador, sin fuentes propias. Un importe como «$5 y $10» no es una fórmula, y lo que no se entienda se queda como estaba escrito.
- **Se puede escribir mientras contesta.** El mensaje espera encima del cuadro, donde se puede cambiar o quitar, y sale al terminar la respuesta o al pararla, con el modelo elegido al escribirlo. Si algo falla, los demás esperan a que se pulse enviar. La cola la lleva la página: si se recarga, se pierde.
- **De las etiquetas HTML que escriben los modelos** solo se aprovechan las que dan forma ([tags.ts](../ui/astral/tags.ts)): `<b>`, `<i>`, `<sub>`, `<sup>` y `<br>` hacen lo suyo, y las de adorno, como `<span style="color:red">`, se quitan. Cualquier otra se ve como texto.

## El cielo

Es real: 8.948 estrellas del catálogo Hipparcos, dibujadas con Babylon.js. En la esfera todas están a la misma distancia, como se ven desde aquí. Al elegir un modelo la cámara entra, cada estrella va a su sitio de verdad y la figura se deshace.

**La tarjeta gráfica es para los modelos.** El cielo dibuja treinta veces por segundo y nada si está quieto. En una conversación se quita de la página: no gasta mientras alguien contesta.

El viaje de llegada dura 9,5 segundos. Sale una vez al día, siempre o nunca, según los ajustes; se salta con una tecla y no aparece con «reducir movimiento».

## Reglas de aspecto

- **Un color por constelación**, solo en su nombre, su figura y el botón de enviar.
- **El movimiento explica algo** y dura poco. Se respeta «reducir movimiento».
- **Las transparencias llevan siempre desenfoque.**
- **Se dice lo que pasa:** si un modelo se está cargando, si hay algo por delante o por qué paso va una imagen.
- **Todo texto, en los dos idiomas**, en `strings.ts`.
