# Instalar y usar

## Lo que hace falta

- **Un Mac con Apple Silicon.** Está medido en un M1 Max de 32 GB. En otros sistemas no se ha probado.
- **[Ollama](https://ollama.com)** 0.40.25, que es la versión con la que se ha hecho.
- **[Deno](https://deno.com)** 2.9.8, solo para compilar o trabajar en el código.
- **Python 3.11 o posterior**, solo para las imágenes.

## Los modelos

```bash
ollama pull lfm3
```
```bash
ollama pull gemma4:26b
```
```bash
ollama pull muse-glimmer-1.5
```

Ocupan 1,7, 16,1 y 19,3 GB en disco. Para que la [bóveda](herramientas.md#la-bóveda) entienda lo que se pregunta, además, `embeddinggemma` (0,6 GB). Para hablar, y para las grabaciones de la bóveda, `lfm3-audio` (2,1 GB), `phonon:es` y `phonon:en` (0,1 cada uno). Astral no descarga nada por su cuenta: si falta uno, lo dice al arrancar y en `/health`.

### En un Mac de 24 GB

Muse no cabe. Este conjunto está probado en un M4 Pro de 24 GB:

| | Modelo | Disco |
|---|---|---|
| Corvus | `lfm3` | 1,7 GB |
| Lupus | `gemma4:e4b` | 9,5 GB |
| Draco y Cetus | `gemma4:26b` | 16,1 GB |

Los modelos se eligen en los ajustes avanzados. La memoria que pueden usar, 19,1 GB, la calcula Astral. El grande solo cabe a solas y deja poca memoria a los demás programas, así que conviene ponerle pocos minutos en memoria. [Cómo rinde](mediciones.md#en-un-mac-de-24-gb).

## Compilar y abrir

```bash
deno task compile
```
Salen `Astral.app`, de unos 74 MB, con el servidor y la página dentro, y `./astral`, que es la misma app desde el terminal:

| | |
|---|---|
| Abrir `Astral.app` | su ventana. El navegador puede entrar a la vez en `http://127.0.0.1:8787`: son las mismas conversaciones |
| `./astral --browser` | sin ventana: abre el navegador |
| `./astral --no-open` | no abre nada, para que lo usen otras apps |

- **Al cerrar la ventana Astral sigue**, y su icono la trae de vuelta. Para salir del todo, ⌘Q.
- **Si ya hay un Astral en marcha**, la app solo abre una ventana sobre él. También vale el de otro Mac, [por un túnel](#la-ventana-aquí-y-astral-en-otro-equipo).
- **Si Ollama está cerrado, la app lo abre.** Pictor no: se arranca aparte.
- Lo que se guarda desde la ventana va a Descargas, sin pisar nada.

**Solo puede escribir en la carpeta personal de quien lo compiló.** Actualizar es cambiar la app.

### Instalarla

```bash
deno task dmg
```

Hace `Astral.dmg`: una ventana con la app y Aplicaciones, para arrastrar una a la otra. Está firmada sin cuenta de desarrollador de Apple: en el Mac que la compila se abre sin más; en otro, la primera vez hay que permitirla en Ajustes del Sistema → Privacidad y seguridad. Después de cada actualización es posible que macOS vuelva a pedir permiso para el micrófono.

Para llevarla a otro Mac donde el usuario se llama distinto, se añaden sus carpetas al compilar, con una coma delante. La misma app vale entonces para los dos, y allí no hace falta Deno:

```bash
ASTRAL_ALSO=",/Users/otra/Astral,/Users/otra/Downloads" deno task dmg
```

**Dos Astral con el mismo Ollama no se ven entre sí:** cada uno reparte la memoria como si fuera suya. Mejor no usarlos a la vez.

## Claves para otras apps

```bash
./astral key create movil
```

La enseña una sola vez. También hay `key list` y `key revoke <nombre>`. La interfaz no necesita ninguna.

## Imágenes

Las hace Pictor, un programa aparte y opcional. Cómo instalarlo y arrancarlo está en [imagen y voz](imagen-voz.md). No arranca solo: Astral lo busca en cada petición, así que se puede abrir después.

## Buscar en internet

Lo hace [Exa](https://exa.ai), y hace falta una clave suya. Se crea en [dashboard.exa.ai](https://dashboard.exa.ai/api-keys) y se pone en los ajustes de la interfaz; Astral la comprueba sin gastar nada y la guarda en el Llavero de macOS.

**Es de pago, con una parte gratis.** El 22 de diciembre de 2026, mil búsquedas costaban 7 dólares y leer mil páginas 1, con 10 dólares gratis al mes. En los ajustes se ve lo gastado en el mes, sumando lo que Exa dice que cuesta cada respuesta. Se guarda solo cuánto, por día, y no qué se buscó. El mes empieza el día 1 en horario UTC, que es una suposición: Exa no dice en qué huso repone la parte gratis. Lo que gaste la misma clave fuera de Astral no se ve aquí.

Lo que se busca y las direcciones que se leen llegan a Exa. Sin clave, o sin saldo, todo lo demás funciona igual y Astral dice qué falta.

## Variables

| | |
|---|---|
| `ASTRAL_HOME` | dónde se guarda todo. `~/Astral` si no se dice |
| `ASTRAL_HOST` | `0.0.0.0` para que la API responda a la red de casa |
| `ASTRAL_GPU_GB` | cuánta memoria da la GPU, en GB. Astral la calcula con la del Mac; solo está medida con 24 y 32 GB, y en los demás se queda corta. La exacta la dice el registro de Ollama al arrancar, en GiB: hay que multiplicar por 1,074 |
| `ASTRAL_MARGIN_GB` | cuánta se deja libre para trabajar. Si no se dice, 2, o 1 en un Mac de menos de 32 GB |
| `ASTRAL_BASE_LFM3`, `_GEMMA`, `_MUSE` | otro nombre para cada modelo |
| `ASTRAL_OLLAMA` | la dirección de Ollama |
| `ASTRAL_PAINTER` | la de Pictor |

El ejecutable solo tiene permiso para los puertos de siempre (11434 y 8790) y para `api.exa.ai`. Con otra dirección hay que compilarlo de nuevo, cambiando `--allow-net` en [deno.json](../deno.json).

## Los modelos en otro equipo

Ollama y Pictor solo escuchan en su propio equipo, y conviene que siga así. Para tener Astral en un Mac y los modelos en otro se lleva cada puerto por un túnel de SSH:

```bash
ssh -N -L 11435:127.0.0.1:11434 -L 8790:127.0.0.1:8790 usuario@otro-mac
```

Y Astral se arranca con `ASTRAL_OLLAMA=http://127.0.0.1:11435` y permiso para ese puerto. Si el túnel se corta, Astral sigue abierto y dice que Ollama no contesta; al volver, funciona sin reiniciarlo.

**La memoria que cuenta es la del equipo de los modelos**, no la del que ejecuta Astral. La dice Pictor desde allí; si no está en marcha al abrir Astral, hay que poner `ASTRAL_GPU_GB`.

### La ventana aquí y Astral en otro equipo

```bash
ssh -N -L 8787:127.0.0.1:8787 usuario@otro-mac
```

Con el túnel abierto, `Astral.app` encuentra ese Astral y solo pone la ventana. Las conversaciones están en el otro, y lo que se guarda va a las Descargas de este. No hace falta ningún túnel público.

## Entrar desde fuera

La interfaz no pide contraseña: se fía de que quien la abre está en el mismo equipo. **Con un túnel como los de VS Code, tiene que ser privado.** Si es público, cualquiera con la dirección puede leer y borrar los chats, usar los modelos y borrar los que pintan. En VS Code se cambia en Puertos → clic derecho en 8787 → Visibilidad del puerto → Privado; así pide la cuenta antes de dejar pasar.

## Si algo falla

| Se ve | Qué mirar |
|---|---|
| «Ollama is not running» | que Ollama esté abierto, o el túnel |
| Un modelo «is not installed» | `ollama pull` con ese nombre |
| No se ofrecen imágenes | `curl http://127.0.0.1:8790/status`: `ready` tiene que ser `true`. Si Pictor contesta `false`, falta descargar un modelo en Ajustes |
| El primer mensaje tarda | está cargando el modelo: de 1 a 6 segundos |
| Todo va lento de repente | otro programa usa la gráfica a la vez, o la memoria está llena |
| La voz no se oye o no escucha | el permiso del micrófono, y abrir la página por `127.0.0.1` o `localhost` |

El registro sale por la terminal, una línea JSON por respuesta: modelo, nivel, duración, tokens y cómo acabó. Nunca lo que se dijo.
