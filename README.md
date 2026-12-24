# Astral

Una familia de modelos propia que vive en tu ordenador. Cuatro nombres, una API compatible con OpenAI y su propia interfaz, todo en una app que se pone delante de [Ollama](https://ollama.com).

| | Para qué |
|---|---|
| **Corvus** | lo pequeño: saludos, títulos, textos cortos |
| **Lupus** | el día a día, documentos, imágenes, y hablar |
| **Draco** | código y problemas de varios pasos |
| **Cetus** | lo más difícil, sin prisa |

Con `astral-auto` no hay que elegir: Astral mira qué se pide y decide quién contesta.

- **Conversa** con herramientas: lee PDF, Word y Excel, escribe archivos y busca en internet.
- **Recuerda lo que le des:** una [bóveda](docs/herramientas.md#la-bóveda) de documentos, imágenes y grabaciones, repartida en bibliotecas, en la que los modelos buscan y te dicen la página o el minuto.
- **Crea y cambia imágenes**, con el modelo que elijas.
- **Habla y escucha:** conversación continua, dictado y notas de voz.
- **Resume lo antiguo** cuando una conversación se alarga, en archivos que puedes leer y corregir.
- **Todo se queda en tu equipo.** Solo sale lo que se busca en internet, y solo si pones una clave de [Exa](https://exa.ai).

## Empezar

Con Ollama en marcha y [los modelos](docs/instalacion.md#los-modelos) descargados:

```bash
deno task compile
```
```bash
open Astral.app
```

Se abre en su ventana, y a la vez en `http://127.0.0.1:8787` para el navegador y otras apps. [Las dos maneras de usarlo](docs/instalacion.md#compilar-y-abrir) salen del mismo programa. Para usarlo desde otra app hace falta una clave, que se enseña una sola vez:

```bash
./astral key create movil
```

```python
from openai import OpenAI
astral = OpenAI(base_url="http://127.0.0.1:8787/v1", api_key="astral-...")
astral.chat.completions.create(model="astral-auto", messages=[{"role": "user", "content": "Hola"}])
```

## Documentación

| | |
|---|---|
| [Instalar y usar](docs/instalacion.md) | requisitos, modelos, variables, dos equipos y qué mirar si algo falla |
| [Los modelos](docs/modelos.md) | la familia, el modo auto, los niveles, los parámetros, la memoria y los resúmenes |
| [Herramientas y archivos](docs/herramientas.md) | qué pueden hacer los modelos, con qué límites y dónde queda |
| [Imagen y voz](docs/imagen-voz.md) | cómo se instalan, se piden y funcionan |
| [La interfaz](docs/interfaz.md) | qué se puede hacer y cómo está hecha |
| [La API](docs/api.md) | rutas, campos propios, avisos y errores |
| [Arquitectura](docs/arquitectura.md) | las piezas, el camino de un mensaje, la memoria y la seguridad |
| [Trabajar en Astral](docs/desarrollo.md) | tareas, pruebas y costumbres del código |
| [Mediciones](docs/mediciones.md) | tiempos, memoria y aciertos, y lo que está sin medir |
| [Decisiones](docs/decisiones.md) | por qué es así, lo aprendido de Ollama, lo que falta y las licencias |

## Estado

Funciona y se usa a diario en un M1 Max de 32 GB, que es el único equipo donde está medido. Lo que falta está en [decisiones](docs/decisiones.md#lo-que-falta).

## Licencia

[MIT](LICENSE). Lo que incluye de otros tiene la suya, en [THIRD_PARTY.md](THIRD_PARTY.md). **Los modelos no van incluidos y no todos permiten lo mismo**: la voz en español, por ejemplo, no admite uso comercial. Están en [decisiones](docs/decisiones.md#licencias-de-los-modelos).

No tiene relación con la empresa Astral, la de `uv` y `ruff`.
