import type { SystemCheck } from './system-status';

/** Portuguese text of a check, for the alert e-mail (the panel has its own translations). */
export function describeCheck(check: SystemCheck, recovered = false): string {
  const d = check.detail ? ` (${check.detail})` : '';
  switch (check.code) {
    case 'api':
      return recovered ? 'a API voltou a responder' : `a API parou${d}`;
    case 'worker':
      return recovered
        ? 'o worker voltou a rodar'
        : `o worker parou: notas e e-mails não estão sendo processados${d}`;
    case 'same_build':
      return recovered
        ? 'API e worker na mesma versão'
        : 'API e worker estão em versões diferentes: reinicie os dois após atualizar';
    case 'migrations':
      return recovered
        ? 'migrações aplicadas'
        : `há migração pendente no banco${d}: rode o passo migrations`;
    case 'outbox_stuck':
      return recovered
        ? 'a fila voltou a andar'
        : `fila parada: ${check.detail ?? 'há'} tarefa(s) esperando há mais de 15 min`;
    case 'outbox_dead':
      return recovered
        ? 'sem tarefas com falha nas últimas 24 h'
        : `${check.detail ?? 'há'} tarefa(s) falharam de vez nas últimas 24 h`;
    case 'rtc':
      return recovered
        ? 'a calculadora de IBS/CBS voltou a responder'
        : `a calculadora de IBS/CBS não responde${d}`;
    case 'fiscal_portal':
      return recovered
        ? 'portais fiscais disponíveis'
        : `portal fiscal fora do ar há mais de 30 min${d}`;
    case 'disk':
      return recovered
        ? 'disco do servidor com folga'
        : `disco do servidor quase cheio${d}: apague backups e imagens antigas (docker image prune)`;
    case 'redis_memory':
      return recovered
        ? 'memória do Redis com folga'
        : `memória do Redis quase no limite${d}: a fila pode parar de aceitar tarefas`;
    case 'retention':
      return recovered
        ? 'limpeza automática ligada'
        : 'limpeza automática desligada (DATA_RETENTION_ENABLED=false)';
    case 'backup':
      return recovered
        ? 'backup em dia'
        : `o último backup tem mais de 36 h${d}: confira o rgnotas-backup.timer`;
  }
}
