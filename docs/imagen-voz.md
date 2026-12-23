# Imagen y voz

Todo esto es opcional. Astral mira en cada petición si está disponible, y si no lo está no lo ofrece.

| | Con qué | Dónde corre |
|---|---|---|
| Crear y cambiar imágenes | FLUX 3 Image Klein o FLUX.2 klein 4B, con mflux | Pictor, `painter/pictor.py`, puerto 8790 |
| Oír | `lfm3-audio` | Ollama |
| Hablar | `phonon:es`, `phonon:en` | Ollama |

## Imágenes

Las pinta **Pictor**, un servicio aparte, porque Ollama no ejecuta estos modelos: FLUX 3 Image Klein y FLUX.2 klein 4B, los dos en 8 bits, con [mflux](https://github.com/mflux-community/mflux). Es opcional; sin él, Astral funciona igual y no ofrece dibujar.

```bash
uv tool install mflux==0.25.0
```
```bash
~/.local/share/uv/tools/mflux/bin/python painter/pictor.py
```

**Los modelos se descargan desde Astral**, en Ajustes → Quién pinta las imágenes. Quedan en `~/modelos/flux3-klein` y `~/modelos/flux2-klein`; `--flux3 CARPETA` y `--flux2 CARPETA` cambian el sitio, por ejemplo si ya estaban en la caché de Hugging Face. Arranca aunque no haya ninguno.

Solo escucha en este equipo, no guarda lo que se le pide y solo sale a internet para descargar, cuando se lo piden. Astral lo busca en `http://127.0.0.1:8790`; `ASTRAL_PAINTER` cambia la dirección. Para probar el resto sin modelos ni red, `--pretend`.

### Quién pinta

| | FLUX 3 | FLUX.2 |
|---|---|---|
| Descarga | 9,9 GB | 8,6 GB |
| Licencia | FLUX Kommunity License: uso comercial solo por debajo de 5 millones de dólares al año | Apache 2.0 |
| Niveles | rápida, normal y alta | uno |
| Lo mejor | acierta más con los textos y las manos | tarda la mitad |

**Pinta FLUX 3 mientras no se elija otro.** Si el elegido no está instalado, pinta el que haya. Si no hay ninguno, pedir una imagen lleva a Ajustes.

| Nivel de FLUX 3 | Tamaño | Pasos | |
|---|---|---|---|
| Rápida | como un cuadrado de 768 | 8 | casi la mitad de tiempo |
| **Normal** | de 1024 | 8 | la de siempre |
| Alta | de 1024 | 16 | el doble de tiempo; mejor si lleva texto |

- **El nivel se elige en la caja**, donde va el esfuerzo cuando se piden palabras. Se queda elegido, también para lo que pinte un modelo a mitad de una respuesta.
- **No hay menos de 8 pasos:** con 4 salen letras medio borradas. FLUX.2 no tiene niveles porque con 8 tarda casi el doble y repite los mismos fallos.
- **Con varias fotos a la vez siempre es rápida.** Cada foto de más alarga mucho el primer paso, y en las otras podría pasar de 8 minutos.
- **Cambiar de nivel no mejora la misma imagen:** pinta otra parecida. Para conservarla, se edita.

### Descargar y borrar

- **Sin cuenta ni clave.** Solo esos dos, y siempre la versión que se ha probado.
- **La descarga sigue sola**, aunque se cierre la página. Si se corta, insiste; si se cancela, se puede seguir desde donde iba. Va de una en una, y deja siempre 5 GB libres en el disco.
- **Un modelo a medias nunca parece instalado:** llega a otra carpeta y se mueve cuando está entero y comprobado.
- **Borrar solo quita los archivos del modelo**, no va a la papelera y espera a que acabe lo que se esté pintando.
- **FLUX 3 enseña antes su licencia** y hay que aceptarla.

### Pedirlas

Hay tres maneras de pedir una imagen:

- **En el chat.** En auto, si la petición es una imagen, se pinta sin que conteste ningún modelo grande. Hace falta que la app pida la herramienta `create_image` (o `"all"`), porque la imagen llega en `astral.tools[].file`, y se descarga de `/v1/files/<id>/content`. Con `"astral": {"make": "image"}` o `"edit"` no hay que adivinarlo.
- **A mitad de una respuesta**, con las herramientas: «escribe un cuento e ilústralo».
- **Como en OpenAI**, en `/v1/images/generations` y `/v1/images/edits`. El texto va al pintor tal cual.

Cómo se decide qué pintar:

- **Lo primero que pides va con tus palabras**, sin que nadie las traduzca ni las adorne.
- **Lo que depende de lo hablado** («ahora de noche») lo redacta Lupus. Corvus se equivocaba: a «ahora un lobo» respondía con un zorro.
- **Editar** cambia la imagen adjunta o, si no hay, la última de la conversación. La original se conserva.

**La memoria.** Una imagen necesita tres piezas, una detrás de otra: quien lee el texto, quien pinta y quien lo convierte en píxeles. Cada una sale antes de que entre la siguiente, y al acabar no queda nada. Entre 5,6 y 8 GB, según el modelo y si se crea o se cambia; [las medidas](mediciones.md#imágenes) están aparte. Draco sale siempre antes de pintar. Lupus también, salvo para crear con FLUX.2, que caben juntos si su conversación es corta. A los 3 segundos de acabar vuelve el que estaba.

**Las fotos grandes se reducen** al tamaño del resultado antes de cambiarlas: FLUX 3 las miraría a 4 megapíxeles, y tardaría varias veces más.

### Vídeos, no

Astral los hizo durante un tiempo y se quitaron: piden mucho equipo y los modelos abiertos todavía no son buenos. **Los que ya hizo se siguen viendo** en su conversación y en Archivos.

**Si alguien pide uno**, el modelo dice que no los hace y ofrece una imagen, sin pintarla. Hay que decírselo en ese mensaje y, si no se está hablando, quitarle las herramientas de pintar: quien clasifica toma los vídeos por imágenes, y saldría un cuadro.

## Cómo hablan Astral y Pictor

Pictor solo escucha en `127.0.0.1`. Rechaza lo que traiga un `Origin` o un `Host` ajeno, para que ninguna web pueda usarlo, y no escribe en ningún sitio lo que se le pide.

| | |
|---|---|
| `GET /status` | `ready`, `loaded`, `size` en bytes, `busy` y `models`, los instalados |
| `GET /machine` | cómo es y cómo está el equipo, para [los modelos](herramientas.md#lo-que-saben-sin-preguntar) |
| `POST /paint` | pintar, con `prompt`, `model`, `width`, `height`, `side`, `seed`, `steps`, `images` |
| Avance, una línea JSON cada vez | `{"step": 1, "total": 8}` |
| Final | `{"image": "<png en base64>", "seconds": 21.3}` |
| Si falla | `{"error": "..."}` |
| `POST /unload` | responde cuando la memoria está libre |
| Los modelos | `GET /models`; `POST /download`, `/cancel` y `/delete` con `model` |

`side` es el tamaño cuando no se dicen `width` y `height`: tantos píxeles como un cuadrado de ese lado. Al cambiar una foto, las proporciones son las suyas.

**Para cancelar se cierra la conexión.** Para entre dos pasos.

Es un archivo suelto de Python sin dependencias propias: se copia donde estén los modelos y se arranca. `--pretend` lo prueba sin modelo.

## Voz

Para hablar con Astral hacen falta tres modelos: uno que oye (`lfm3-audio`), el que contesta y otro que habla (`phonon:es` o `phonon:en`). Los tres van en Ollama. Los de oír y hablar son opcionales.

```python
astral.audio.transcriptions.create(model="astral-oido", language="es", file=open("frase.wav", "rb")).text
astral.audio.speech.create(model="astral-voz", voice="es", input="Hola.")    # WAV; también response_format="pcm"
```

- **Lo que entra es WAV** de 16 bits y un canal. Un silencio devuelve un texto vacío: el modelo, si se lo dan, oye «Gracias».
- **Lo que sale es WAV o PCM** de 24 kHz, según se genera. No hay MP3. Una petición admite 4.096 caracteres, y `language` es `es` si no se dice otro.
- **Es mejor no decir el idioma al transcribir.** Con el equivocado, «Who are you?» se convierte en «¿Quién eres?» o en algo sin sentido; sin decirlo acertó las diez frases de prueba. La respuesta trae `language` si por el texto está claro que es español o inglés.
- **Hablar no espera turno**, para que la primera frase suene mientras el modelo escribe el resto. Oír sí.
- **Lo que se dice en una conversación hablada no se guarda** ni aparece en el registro. Las notas de voz sí: son un archivo más de la conversación y se borran con ella. Los modelos no las ven, solo su transcripción.

**La conversación continua** la abre la interfaz con `POST /app/voice`. Ollama no mantiene más de tres modelos a la vez (`OLLAMA_MAX_LOADED_MODELS`; aquí, `mostLoaded`), así que mientras dura se quedan solo esos tres y Corvus sale. Al cerrarla, o a los 3 minutos sin noticias, todo vuelve a como estaba. Empieza en el idioma de la página y cambia al que se hable; la voz del otro sale antes de que entre la nueva.

Con `"astral": {"voice": true}` el modelo contesta como se habla, en una a tres frases y sin razonar. En auto contesta Lupus, sin clasificar. Las conversaciones largas se resumen al volver a escribir.

También puede crear y cambiar imágenes. El modelo sale de la memoria mientras tanto, así que deja escrita antes la frase que se dirá al terminar, y vuelve mientras suena. Los que oyen y hablan se quedan.

En el M1 Max, desde otro Mac y con voces sintéticas, la respuesta empieza a sonar unos 0,7 segundos después de recibir la frase. Contando lo que tarda la página en notar que has terminado, de 1,3 a 1,6. Lupus crece unos 0,4 GB con cada respuesta y hay que recargarlo cada 15 más o menos: se hace mientras suena la anterior, para que no se note.

**Licencia:** Phonon en español es CC BY-NC 4.0, sin uso comercial.

### Cómo escucha la página

Está en [ui/astral/voice](../ui/astral/voice). El micrófono da trozos de 20 ms a 16 kHz, y [ear.ts](../ui/astral/voice/ear.ts) decide cuándo empieza y acaba una frase por el volumen sobre el ruido de la sala. Exige además tono de voz: un golpe no lo tiene, y quien transcribe oiría «Gracias».

- **A los 260 ms de silencio ya se transcribe.** La respuesta se pide según cómo acaba la frase: a los 480 ms si es una pregunta, 650 si acaba en punto, 900 si no lleva puntuación y 1.500 si queda a medias («y», «para»). Está en `patience`, en [words.ts](../ui/astral/voice/words.ts).
- **Si se sigue hablando**, se descarta y se junta con lo nuevo.
- **La respuesta se dice frase a frase**, según se escribe.
- **Hablar encima la interrumpe**, y en la conversación queda solo lo que llegó a sonar. Se compara con lo que Astral está diciendo, para que no se conteste a sí mismo.
- **Mientras pinta no escucha**, para que un ruido no tire el trabajo.

El dictado y las notas de voz usan el mismo micrófono y `/v1/audio/transcriptions`, sin abrir una conversación hablada. El dictado deja el texto en la caja; la nota se envía, con su transcripción como mensaje.
