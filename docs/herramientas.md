# Herramientas y archivos

Una petición las pide en `astral.tools`: por su nombre, o `"all"`. Sin eso, Astral se comporta como un modelo normal. La interfaz las pide siempre.

```json
{ "model": "astral-auto", "messages": [...], "astral": { "tools": "all", "space": "<un uuid por conversación>" } }
```

| Herramienta | Qué hace |
|---|---|
| `web_search`, `web_fetch` | buscar y leer páginas |
| `list_files`, `read_file`, `search_files`, `view_image` | leer los archivos de la conversación: texto, código, PDF, Word, Excel e imágenes |
| `create_file`, `edit_file` | escribir archivos de texto. La versión anterior se guarda siempre, y borrar no existe |
| `create_image`, `edit_image` | pintar y cambiar imágenes, si Pictor está en marcha |
| `create_video` | hacer un vídeo de cinco segundos, si Horologium está en marcha |

- **Cada petición recibe solo las que tienen sentido.** Sin archivos no hay herramientas para leerlos, y Corvus solo busca y lee.
- **Frenos:** 15 pasos, 10 minutos, o la misma llamada tres veces. Entonces contesta con lo que tenga, y la respuesta lo dice en `astral.limit`.
- **Las herramientas de tu app** van en `tools`, como en OpenAI, y se pueden mezclar con las de Astral. No se puede forzar una con `tool_choice`.
- **Archivos adjuntos:** `/v1/files` y `{"type": "file", "file": {"file_id": "..."}}`. Los cortos van enteros en el mensaje; de los largos va el principio, y el modelo lee el resto por partes. De un PDF escaneado van las páginas como imagen.

**Seguridad:**

- Astral nunca se conecta a internet: las búsquedas y las páginas pasan por los servidores de Ollama.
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
| Documento que va entero en el mensaje | 24.000 caracteres; de los más largos van los 6.000 primeros |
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
