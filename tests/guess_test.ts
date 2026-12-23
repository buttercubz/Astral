import { assertEquals } from "@std/assert";
import { guess } from "../ui/astral/guess.ts";

const alone: Record<string, string[]> = {
  image: [
    "Dibuja un gato con sombrero",
    "dibújame un dragón",
    "Crea una imagen de una galaxia",
    "genera un logo para mi tienda",
    "Hazme una ilustración de un lobo",
    "¿Puedes crear una foto de un coche rojo?",
    "por favor, diseña un póster de jazz",
    "Draw a cat",
    "create an image of a fox",
  ],
  audio: [
    "Lee esto en voz alta: hola a todos",
    "crea un audio con este texto",
    "Convierte este texto en audio",
    "hazme una locución del anuncio",
    "Read this aloud",
  ],
  video: [
    "Hazme un vídeo de un gato que salta",
    "crea un video de las olas",
    "genera un clip corto de un tren",
    "¿Puedes hacer una animación de un cohete?",
    "grábame un vídeo de la lluvia",
    "make a video of a dancing robot",
  ],
  words: [
    "haz un script que descargue vídeos",
    "¿Qué vídeo me recomiendas?",
    "resume este vídeo en tres frases",
    "",
    "Explícame cómo editar una imagen en CSS",
    "¿Qué es una imagen ISO?",
    "Haz una lista para la mudanza",
    "crea una tabla con tres impresoras",
    "cambia el orden de la lista",
    "por qué no carga la imagen de mi web",
    "lee este archivo y resúmelo",
    "Cómo transcribo un audio",
    "haz un script que descargue fotos",
    "crea una función que redimensione una imagen",
    "haz un programa para editar fotos",
    "crea un script que pase texto a audio",
    "genera un resumen de este audio",
  ],
};
const withPicture: Record<string, string[]> = {
  edit: [
    "edita esta imagen con un fondo azul",
    "Quita el fondo",
    "ponle un sombrero",
    "cambia el color del coche a rojo",
    "añade nieve",
    "haz que parezca de noche",
    "edit this photo",
  ],
  words: ["¿Qué hay en esta imagen?", "describe la foto", "¿de qué color es el coche?"],
};

Deno.test("asking for an image or for audio is understood from how it begins", () => {
  for (const [what, all] of Object.entries(alone)) {
    for (const text of all) assertEquals([text, guess(text, false) ?? "words"], [text, what]);
  }
});
Deno.test("with a picture, what is asked for is to change it", () => {
  for (const [what, all] of Object.entries(withPicture)) {
    for (const text of all) assertEquals([text, guess(text, true) ?? "words"], [text, what]);
  }
});
