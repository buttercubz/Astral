# Herramientas y archivos

Una petición las pide en `astral.tools`: por su nombre, o `"all"`. Sin eso, Astral se comporta como un modelo normal. La interfaz las pide siempre.

```json
{ "model": "astral-auto", "messages": [...], "astral": { "tools": "all", "space": "<un uuid por conversación>" } }
```

| Herramienta | Qué hace |
|---|---|
| `web_search`, `web_fetch` | buscar y leer páginas, si hay una clave de Exa |
| `list_files`, `read_file`, `search_files`, `view_image` | leer los archivos de la conversación: texto, código, PDF, Word, Excel e imágenes |
| `create_file`, `edit_file` | escribir archivos de texto. La versión anterior se guarda siempre, y borrar no existe |
| `create_image`, `edit_image` | pintar y cambiar imágenes, si Pictor está en marcha |
| `create_video` | hacer un vídeo de cinco segundos, si Horologium está en marcha |
| `device_status` | cómo está el equipo ahora: hora, memoria, modelos cargados y el mayor que cabe, disco, batería y lo que lleva gastado la conversación |

- **Cada petición recibe solo las que tienen sentido.** Sin archivos no hay herramientas para leerlos, y Corvus solo busca, abre páginas, lee y mira el equipo. Si se le pide código no recibe ninguna: con ellas buscaba, o decía que no podía.
- **Si el mensaje es solo una dirección**, se abre antes de contestar, igual que cuando se pide buscar. Corvus decía «lo acabo de mirar y no existe» sin haberla abierto.
- **Buscar cuando lo pides tú:** con `"search": true` siempre hay una búsqueda antes de la respuesta. Si el modelo contesta sin buscar, ese texto no se enseña y se le vuelve a pedir; si insiste, Astral busca con tus palabras y le da el resultado.
- **Buscar por su cuenta:** las instrucciones le piden mirar lo que puede haber cambiado, como cargos, precios, versiones o récords, y no lo que no cambia. [Está medido](mediciones.md#buscar-en-internet).
- **Pedirle una imagen o un vídeo a Corvus**, que no puede hacerlos: si lo parece, lo confirma quien clasifica y Astral lo encarga. Lo demás lo contesta Corvus.
- **Frenos:** 15 pasos, 10 minutos, o la misma llamada tres veces. Entonces contesta con lo que tenga, y la respuesta lo dice en `astral.limit`.
- **Las herramientas de tu app** van en `tools`, como en OpenAI, y se pueden mezclar con las de Astral. No se puede forzar una con `tool_choice`.
- **Archivos adjuntos:** `/v1/files` y `{"type": "file", "file": {"file_id": "..."}}`. Van enteros en el mensaje mientras quepan 100.000 letras entre todos los de la conversación; [lo que no cabe](#documentos-que-no-caben) se lee por partes. De un PDF escaneado van las páginas como imagen.

## Documentos que no caben

Un modelo que solo recibe el principio contesta como si lo hubiera leído todo, así que Astral no lo deja en sus manos:

- **De un texto o un PDF** van las primeras 24.000 letras, y no puede contestar sin leer algo más o buscar en él. Si contesta antes, ese texto no se enseña y se le vuelve a pedir; si insiste, Astral le abre la parte siguiente.
- **De un Excel** van la primera hoja y un índice de las demás: cuántas filas tiene cada una, desde qué línea y cómo empieza. Con eso sabe lo que le falta, y no se le obliga.
- **La respuesta dice qué parte leyó**, porque lo cuenta Astral y no el modelo. Llega en `astral.read`, y la interfaz lo pone al pie.

## Lo que saben sin preguntar

Los modelos reciben en sus instrucciones la fecha, qué modelo real tienen detrás, qué puede crear Astral en ese momento y quién lo desarrolla. También el equipo en el que corren: modelo, chip, memoria y sistema. Lo que cambia a cada rato no va ahí, porque habría que volver a leer la conversación entera: para eso está `device_status`.

- **A todos menos Corvus se les dice que no hacen música** y que no son solo de texto: al pedirle una canción, Lupus contestaba que solo sabía escribir, cuando también crea imágenes y vídeos.
- **A Corvus se le recuerda en cada mensaje el idioma del usuario** ([language.ts](../src/engine/language.ts)): en cuanto contestaba una vez en inglés, por haber leído algo en inglés, seguía así. Solo si está claro que es español o inglés, y no si el mensaje habla de idiomas.
- **A Corvus se le dice menos:** ni el equipo, que contaba hasta al saludar, ni su modelo real, porque se lo atribuía a quien hizo Astral. Lo mira si se le pregunta.
- **Es el equipo de los modelos, no el de Astral.** Si `ASTRAL_OLLAMA` apunta a otro, lo cuenta Pictor desde allí. Sin Pictor no se sabe, y no se dice nada.
- **Nunca sale** el nombre del equipo, el usuario, el número de serie, la dirección ni la zona horaria por su nombre: un modelo podría escribirlos en una búsqueda.

## Seguridad


- Astral solo sale a un sitio de internet, `api.exa.ai`. Las páginas también las lee Exa: el equipo no se conecta nunca a la web que se lee.
- El modelo solo puede abrir direcciones que hayas escrito tú o que vengan de una búsqueda, de una página o de un archivo tuyo. No puede inventarse una, que es como una web engañosa intentaría sacar información.
- Lo que viene de fuera llega marcado como información, no como órdenes.
- Los documentos se abren en un proceso sin ningún permiso y con límite de tiempo.
- Lo que escribe un modelo nunca se ejecuta, ni siquiera un HTML.

## Los límites, en cifras

| | |
|---|---|
| Pasos por respuesta | 15 |
| Tiempo con herramientas | 10 minutos |
| La misma llamada | 3 veces |
| Cada archivo que se sube | 100 MB |
| Cada archivo que escribe un modelo | 2 MB, solo formatos de texto |
| Documentos que van enteros en el mensaje | 100.000 letras entre todos; uno de hasta 24.000 va siempre |
| Páginas escaneadas que van como imagen | 4 |
| Resultados de una búsqueda | 5 |

## Dónde quedan los archivos

Cada conversación tiene su carpeta en `~/Astral/conversaciones/<id>/`. Ahí están los adjuntos, lo que escriben los modelos, las imágenes, los vídeos y las notas de voz.

- **Al cambiar un archivo, el anterior se guarda** en `.versiones/`, y quien tuviera su identificador sigue viendo aquel.
- **Dos archivos con el mismo nombre no se pisan:** el segundo recibe un número.
- **Las notas de voz y los vídeos no los ven los modelos.** Lo que dice una nota ya va escrito en el mensaje.
- **Borrar una conversación borra su carpeta** y sus resúmenes.

## Añadir una herramienta

1. Se escribe como un `Tool` ([src/tools/tool.ts](../src/tools/tool.ts)): nombre, descripción en inglés, parámetros, límite de tiempo y `run`. Lo que lance `run` se le cuenta al modelo, que puede probar otra cosa.
2. Se añade a la lista de [src/tools/toolbox.ts](../src/tools/toolbox.ts), que decide cuándo se ofrece.
3. Si lo que devuelve viene de fuera, `outside: true`: llegará marcado como información y no como órdenes.
4. Si puede sacar al modelo de la memoria, `displaces: true`: Astral le hará sitio otra vez antes de seguir.
