/**
 * Texto do indicador de nuvem na barra do editor (M2.2), puro para ser testado: uma frase
 * curta para a barra e uma explicação completa para o título/leitor de tela.
 */
import type { SyncStatus } from "./sync.ts";

export type CloudTone = "neutro" | "ok" | "andamento" | "alerta" | "erro";
export type CloudLabel = { text: string; detail: string; tone: CloudTone };

function clock(at: number): string {
  return new Date(at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

export function cloudLabel(status: SyncStatus | null, now = Date.now()): CloudLabel {
  if (!status) return { text: "Nuvem: verificando…", detail: "Conferindo o projeto na nuvem do workspace.", tone: "andamento" };
  switch (status.state) {
    case "local":
      return { text: "Só neste navegador", detail: status.reason, tone: "neutro" };
    case "pendente":
      return { text: "Nuvem: na fila", detail: "Alterações gravadas neste navegador; sobem para a nuvem em instantes.", tone: "andamento" };
    case "enviando":
      return { text: "Enviando para a nuvem…", detail: "Gravando a versão atual na nuvem do workspace.", tone: "andamento" };
    case "sincronizado":
      return { text: `Salvo na nuvem · ${clock(status.at)}`, detail: `Versão ${status.version} na nuvem do workspace. Outros membros veem este projeto na aba "Na nuvem".`, tone: "ok" };
    case "offline": {
      const seconds = status.retryAt ? Math.max(0, Math.ceil((status.retryAt - now) / 1000)) : 0;
      const when = status.retryAt ? (seconds > 0 ? ` Nova tentativa em ${seconds} s.` : " Tentando de novo…") : "";
      return { text: "Nuvem: aguardando conexão", detail: `${status.message}${when} Nada se perde: a fila fica neste navegador.`, tone: "alerta" };
    }
    case "conflito":
      return { text: "Conflito com a nuvem", detail: "Outra aba ou dispositivo salvou este projeto antes. Escolha qual versão manter.", tone: "erro" };
    case "parado":
      return { text: "Nuvem pausada", detail: status.message, tone: "erro" };
  }
}
