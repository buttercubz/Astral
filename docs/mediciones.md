# Mediciones

Todo, el 22 de diciembre de 2026, en un M1 Max de 32 GB con Ollama 0.40.25, salvo que se diga otra cosa. Son medidas de un solo equipo, y muchas de pocos casos: el número está puesto para que se pueda juzgar.

## Los modelos de conversación

| | Muse Glimmer 1.5 | Gemma 4 26B | Gemma 4 e4b | LFM3 1.7B |
|---|---|---|---|---|
| **En Astral** | Draco y Cetus | Lupus | – | Corvus |
| **Nota** | **98** (150/153) | **97** (132/136) | 83 (130/156) | 81 (112/138) |
| Código | 9/10 | 2/2 | 7/10 | 5/10 |
| Agentes | 8/8 | 3/3 | 3/8 | 6/8 |
| Visión | 10/10 | 9/10 | 8/10 | – |
| Español | 9/10 | 9/10 | 4/10 | 6/10 |
| Texto largo | 4/4 | 2/2 | 4/4 | 1/4 |
| Escribe, tokens/s | 31 | 58 | 102 | 115 |
| Lee, tokens/s | 150 | 705 | 1.483 | 2.477 |
| Memoria al cargar | 19,7 GB | 16,7 GB | 9,5 GB | 1,8 GB |
| Carga | 5,7 s | 4,1 s | 3,8 s | 1,1 s |

Hasta 5 minutos por respuesta. Muse, en `medium`; los demás, pensando. A Gemma 26B le faltaron 22 pruebas, sobre todo de código y agentes.

## El modo auto

150 peticiones en español: 100 para ajustarlo y 50 nuevas, escritas sin ver ningún resultado.

| Quién clasifica | 100 primeras | 50 nuevas | Manda algo difícil a Corvus | Tiempo |
|---|---|---|---|---|
| **Lupus, sin pensar** | 97 | 48 | 0 | 0,7 s |
| D3 | 90 | 42 | 0 | 1,6 s |
| Corvus | 81 | 33 | 2 | 0,4 s |

Ya con las reglas de Astral, elige el modelo justo en 135 de 150 y se queda corto en 6.

### Corvus, pensando y sin pensar

El 23 de diciembre de 2026, en el M4 Pro. Las 20 preguntas son abiertas, de datos cortos, una vez cada una, con una búsqueda inventada que no ayudaba; los mensajes son los de un chat real en el que había fallado:

| | Sin pensar | Pensando |
|---|---|---|
| Datos sencillos | 14 de 20, 0,4 s | **19 de 20**, 2,6 s; la peor, 15 s |
| Busca, en los dos mensajes en que había fallado | 3 de 20 | **12 de 12** |

Con todo lo de ahora, en cuatro mensajes de ese chat: busca o abre el enlace 17 de 17 veces, y contesta en español las 17. El relevo a Lupus se probó una vez con los modelos reales, con un tope de 40 tokens para forzarlo: 6,9 s en total.

## Buscar en internet

Sin pedirlo, solo mirando si el modelo pide la herramienta. Diez preguntas cuya respuesta cambia (cargos, precios, versiones, récords) y otras que no:

| | Busca cuando debe | No busca cuando no debe |
|---|---|---|
| Lupus, antes | 5 de 10 | – |
| **Lupus, ahora** | **10 de 10** | **10 de 10** |
| Corvus, antes | 10 de 10 | 11 de 14 |
| **Corvus, ahora** | **10 de 10** | **13 de 14** |

Lo que cambió fue una frase de las instrucciones. Sin ella, Lupus decía de memoria quién dirige una empresa, y se equivocaba. Las 10 que Lupus busca se midieron con las instrucciones de ahora; las demás, con frases casi iguales de un rato antes. Lo que Corvus busca sin deber es quién escribió el Quijote.

## Lo que saben del equipo

Con los datos del M1 Max, a Lupus y a Corvus se les preguntó en qué máquina corren, cuánta memoria queda y si cabría un modelo de 30 GB: las seis respuestas fueron buenas. Lupus no nombró el equipo en las dos preguntas que no iban de eso. Con las instrucciones de ahora, Corvus acertó quién hizo Astral en tres de tres, y miró en qué equipo corre en dos de tres.

Las instrucciones y herramientas nuevas suman unos 250 tokens. Solo se leen en el primer mensaje: 0,3 s más en Lupus y, por su velocidad, unos 1,7 s en Draco.

## Documentos largos

Las mismas preguntas y los mismos archivos, con Lupus, antes y después de [no dejarle contestar con solo el principio](herramientas.md#documentos-que-no-caben). Una vez cada una:

| | Antes | Ahora |
|---|---|---|
| Resumir un PDF de 64.000 letras | leyó el 9 %, 35 s | entero, más de 88 s |
| Conclusiones de un texto de 47.000 | el 13 %, 48 s, sin avisar | entero, 77 s |
| Una tabla de un Excel de 649.000 y 34 hojas | la primera hoja y parte de otra, con comentarios recortados, 77 s | la primera hoja, exacta, y pregunta por las demás, 36 s |
| Una hoja concreta de ese Excel | – | las 6 filas, exactas, 25 s |

## La bóveda

En el M4 Pro de 24 GB, el 23 de diciembre de 2026.

**Buscar.** 197 trozos de documentos en español, con 36 preguntas hechas con otras palabras y 12 de términos exactos:

| | Con otras palabras, entre los 5 primeros | Exactas |
|---|---|---|
| Solo palabras | 12 de 36 | 11 de 12 |
| Palabras, y Lupus añade sinónimos | 15 | 11 |
| `qwen3-embedding:0.6b` | 16 | 7 |
| `embeddinggemma` | 32 | 10 |
| Mitad y mitad, sumando puestos | 17 | 12 |
| **6 por significado y 2 por palabras**, que es lo que hace | **32**, entre los 8 | **12**, entre los 8 |

**Saber si la pregunta tiene que ver con la bóveda.** Con el listón en 0,27 mira en 54 de 56 preguntas sobre lo que hay, y de más en 3 de 58 de cualquier otra cosa. Con 0,3 eran 48 y 2, y en el M1 Max se vio lo que cuesta: Lupus no buscó por su cuenta y dijo que no lo sabía.

**Preparar.** Con Lupus en `gemma4-lite:e4b`:

| | |
|---|---|
| Mirar una página | 1,6 a 2,5 s. A más de 900 × 1273 puntos tarda más y no lee mejor |
| Escuchar | 25 veces más rápido que la grabación, con el 93 % de las palabras. Casi todo lo que falla son números escritos con cifras |
| Los significados, sin la gráfica | 10 a 13 trozos por segundo. Una pregunta, 0,15 s, y 0,7 si hay que cargarlo |
| Comparar 20.000 trozos, unas 8.000 páginas | 7 ms |

Un manual de 400 páginas, 1.200 trozos: se guarda y se dibuja en 5 s, se busca por palabras al momento y por significado en dos minutos, y mirar todas sus páginas tarda entre 12 y 20 minutos. La página no se para mientras tanto.

**Contestar.** Diez preguntas sobre dos manuales de moto en inglés, casi iguales y con pares de apriete distintos, un acta con una tabla dentro de una imagen, un contrato escaneado, una reunión grabada y unas notas. Dos no tenían respuesta, y una no tenía que ver:

| | Bien | Por respuesta |
|---|---|---|
| Lupus (`gemma4-lite:e4b`) | 10 de 10 | 4 a 15 s |
| Corvus | 8 de 8; las dos últimas no se hicieron | 4 a 25 s |

Lupus no confundió los manuales, dijo la página, y cuando no estaba lo dijo. Corvus acertó los datos y adornó alguno con detalles que no estaban, así que en Auto no contesta estas preguntas. Las que solo piden un dato van a Lupus aunque parezcan difíciles: Draco también acierta, pero tarda casi 30 s si hay que cargarlo.

## Títulos

Con el formato y los ejemplos de ahora, Corvus tituló bien 10 primeros mensajes, dos veces cada uno; en dos se le fue el idioma. Antes contestaba al mensaje en vez de titularlo en casi todos.

## Tiempos de respuesta en Astral

Entre dos Macs, por un túnel: un saludo con Corvus, 2,7 s; reescribir con Lupus sin pensar, 4 s; explicar con Lupus, 10 s; código con Draco ya cargado, 25 s. Parar a mitad funciona, y la siguiente empieza 0,2 s después.

## Memoria

| | |
|---|---|
| Lo que crece Lupus por cada respuesta hablada | 0,4 GB |
| Lo que gasta una conversación, medido con LFM3-VL | 14 KB por token; su arquitectura dice 12,3 |
| LFM3-VL tras 24 minutos de uso | de 1,8 a 4,8 GB |
| LFM3-Audio y Phonon, trabajando | 2,2 y 0,14 GB |

## Imágenes

Los dos modelos en 8 bits, con mflux 0.25.0. **El tiempo de FLUX 3 en el M1 Max está sin medir**: es una estimación, a partir de lo que tarda FLUX.2 en los dos equipos.

| | M4 Pro, 24 GB | M1 Max |
|---|---|---|
| FLUX.2, crear | 35 s | 21,8 s, con el Pictor anterior |
| FLUX.2, editar | | de 51 a 68 s, con el Pictor anterior |
| FLUX 3 rápida, crear | 40 s | unos 25 s, estimado |
| FLUX 3 normal, crear | 72 s | unos 50 s, estimado |
| FLUX 3 alta, crear | 140 s | unos 90 s, estimado |
| FLUX 3 rápida, editar | 84 s | |
| FLUX 3 normal, editar | unos 165 s, calculado a 20 s por paso | |
| FLUX 3 alta, editar | unos 325 s, calculado igual | |

**La memoria**, a 1024×1024, medida en el M4 Pro. El pico de MLX es el que Astral cuenta; el del proceso, lo que ocupa de verdad:

| | Pico de MLX | Pico del proceso |
|---|---|---|
| FLUX.2, crear | 5,6 GB; antes, 8,9 | 6,2 GB; antes, 16,1 |
| FLUX.2, editar | 6,4 GB; antes, 9,7 | 6,9 GB; antes, 18,4 |
| FLUX 3, crear | 6,4 GB | 7,3 GB |
| FLUX 3, editar | 8,0 GB | 8,8 GB |
| FLUX.2 y FLUX 3, con cuatro fotos | 10,8 y 10,9 GB | 9,5 y 10,3 GB |

El Pictor anterior ocupaba bastante más de lo que Astral le reservaba, porque MLX se guardaba sin límite lo que iba soltando. Ahora tiene un tope de 250 MB y cada pieza sale antes de que entre la siguiente. Con la misma semilla, FLUX.2 pinta exactamente lo mismo que antes: 0 píxeles distintos.

**Qué calidad esperar.** Las mismas descripciones en los dos. Son muy pocas imágenes: orienta, no demuestra.

| | FLUX.2 | FLUX 3, 8 pasos |
|---|---|---|
| Texto a mano en una pizarra | escribió «COFFE» las tres veces | bien |
| Manos de un relojero | una mano de más en 2 de 3 | dos, bien colocadas |
| Rótulo de una panadería | bien | mal en 2 de 2; con 16 pasos, bien en 3 de 3 |

En total, los textos de FLUX 3 salieron bien 4 de 6 veces con 8 pasos y 5 de 6 con 16. En lo demás los dos niveles se parecen mucho. En 16 bits, FLUX.2 tarda en el M1 Max una cuarta parte menos (21,8 s y no 28,6). Compilar los bloques o dar más caché no acelera FLUX 3.

En español entienden igual que en inglés, probado con FLUX.2. Fallo visto en él: se pide un lobo y salen dos.

**Quién escribe el pedido.** Para lo primero que se pide valen las palabras del usuario. Si depende de lo hablado, Corvus se equivocaba («ahora un lobo» daba un zorro, y «mejor verde», un tejado rojo) y Lupus acertó los seis casos.

**Pedirlas hablando.** De 16 frases, Lupus acertó las 16: 9 pedían una imagen o un cambio y 7 no.

**Pedir un vídeo.** Con los modelos de verdad y Pictor simulado: Lupus (`gemma4-lite:e4b`) dijo que no los hace y ofreció una imagen en 7 de 7, una de ellas hablando, sin pintar ninguna. Al contestar «sí, vale», la pintó. Corvus dijo que no en 2 de 2, y una vez recomendó buscar otro programa.

## Voz

Con voces sintéticas:

| | |
|---|---|
| Transcribir una frase | 0,14 a 0,37 s |
| Una nota de 8,6 s | 0,4 s; 1,6 la primera vez |
| Empezar a sonar, desde que recibe la frase | 0,69 s de mediana y 0,79 la peor, de cinco |
| Lo mismo, contando que la página note el silencio | 1,28 a 1,55 s, cinco turnos |
| Phonon mientras Lupus escribe | empieza en 0,02 s; Lupus baja de 49 a 46 tokens/s |
| Con Draco en `low` | 5 s de mediana |
| Palabras mal oídas | del 1,5 al 4,5 %, casi todas en «Ollama» |
| Una foto pedida hablando | 24,6 s hasta la frase final |

## En un Mac de 24 GB

El 23 de diciembre de 2026, en un M4 Pro con otros programas abiertos y el intercambio con el disco ya en uso. Una vez cada cosa, y los dos primeros mientras se descargaba otro modelo:

| | LFM3 1.7B | Gemma 4 e4b | Gemma 4 26B |
|---|---|---|---|
| Carga | 0,9 s | 5,9 s | 8,2 s |
| Escribe, tokens/s | 116 | 42 | 50 |
| Lee unos 4.000 a 5.000 tokens, por segundo | 1.638 | 948 | 585 |
| Memoria | 1,7 GB | 9,5 GB | 16,6 GB |

- **El 26B funciona, pero aprieta:** quedó libre el 14 % de la memoria y se movieron 9 GB entre memoria y disco. Una función corta con Draco tardó 25 s, con la carga incluida.
- **Clasificar con e4b:** de las 50 peticiones nuevas, 45 con el tipo correcto y 46 con el modelo justo, 3 cortas y ninguna difícil a Corvus, en 0,31 s.
- **Voz:** abrirla, 4,1 s; una respuesta escrita, 2,7 s. Transcribió bien dos frases sintéticas.

## Lo que está sin medir

- La voz con micrófonos y personas de verdad, el eco con altavoces, Safari y el móvil.
- Los niveles `low`, `high` y `extra` de Draco, y Cetus entero.
- Conversaciones que lleguen de verdad al tope de Lupus o Draco.
- Resumir una conversación larga sin perder datos: solo hay una prueba corta, 10 de 10.
- Auto y voz con un modelo distinto del que trae Lupus.
- La bóveda con manuales de verdad de cientos de páginas (el de la prueba era inventado), con grabaciones largas y con `gemma4:26b` mirando las páginas.
- Cualquier equipo que no sean esos dos.
