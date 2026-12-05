import type { Language } from "@sculptr/sdk";

export interface CoopText {
  together: string;
  shots: string;
  bubble: string;
  bounce: string;
  marks: string;
  bubbleKey: string;
  readyKey: string;
  fade: string;
  sounds: string;
  click: string;
  tally: (deaths: number, rescues: number) => string;
  noShots: string;
  noBubble: string;
  /** Drawn over the game, as pictures. */
  rescue: string;
  fly: (key: string) => string;
  ready: (count: number, total: number, key: string) => string;
  rescued: (who: string, whom: string) => string;
}

/** One row per language, in this order. */
const row = (
  together: string,
  shots: string,
  bubble: string,
  bounce: string,
  marks: string,
  bubbleKey: string,
  readyKey: string,
  fade: string,
  sounds: string,
  click: string,
  deaths: string,
  rescues: string,
  noShots: string,
  noBubble: string,
  rescue: string,
  fly: string,
  ready: string,
  rescued: string,
): CoopText => ({
  together,
  shots,
  bubble,
  bounce,
  marks,
  bubbleKey,
  readyKey,
  fade,
  sounds,
  click,
  tally: (d, r) => `${deaths}: ${d} · ${rescues}: ${r}`,
  noShots,
  noBubble,
  rescue,
  fly: (key) => fly.replace("{key}", key),
  ready: (count, total, key) => `${ready.replace("{key}", key)} ${count}/${total}`,
  rescued: (who, whom) => rescued.replace("{who}", who).replace("{whom}", whom),
});

const TEXT: Partial<Record<string, CoopText>> = {
  en: row("Together", "Shared shots", "Rescue bubble", "Bounce on friends", "Death marks", "Bubble", "Ready", "Fade friends when close", "Sounds", "Click on the game to ping a spot.", "Deaths", "Rescues", "No bullet found in this game.", "This game's restart could not be found.", "Help!", "Press {key} to fly to your friend", "Ready ({key})", "{who} rescued {whom}"),
  fr: row("Ensemble", "Tirs partagés", "Bulle de secours", "Rebondir sur les amis", "Marques de mort", "Bulle", "Prêt", "Estomper les amis proches", "Sons", "Clique sur le jeu pour signaler un endroit.", "Morts", "Sauvetages", "Aucune balle trouvée dans ce jeu.", "Le redémarrage de ce jeu est introuvable.", "À l'aide !", "Appuie sur {key} pour rejoindre ton ami", "Prêts ({key})", "{who} a sauvé {whom}"),
  de: row("Gemeinsam", "Geteilte Schüsse", "Rettungsblase", "Auf Freunden abspringen", "Todesmarkierungen", "Blase", "Bereit", "Nahe Freunde ausblenden", "Töne", "Klicke ins Spiel, um eine Stelle zu markieren.", "Tode", "Rettungen", "In diesem Spiel wurde keine Kugel gefunden.", "Der Neustart dieses Spiels wurde nicht gefunden.", "Hilfe!", "Drücke {key}, um zu deinem Freund zu fliegen", "Bereit ({key})", "{who} hat {whom} gerettet"),
  es: row("Juntos", "Disparos compartidos", "Burbuja de rescate", "Rebotar en amigos", "Marcas de muerte", "Burbuja", "Listo", "Atenuar amigos cercanos", "Sonidos", "Haz clic en el juego para señalar un punto.", "Muertes", "Rescates", "No se encontró ninguna bala en este juego.", "No se encontró el reinicio de este juego.", "¡Ayuda!", "Pulsa {key} para volar hacia tu amigo", "Listos ({key})", "{who} rescató a {whom}"),
  it: row("Insieme", "Colpi condivisi", "Bolla di soccorso", "Rimbalza sugli amici", "Segni di morte", "Bolla", "Pronto", "Sfuma gli amici vicini", "Suoni", "Clicca sul gioco per segnalare un punto.", "Morti", "Salvataggi", "Nessun proiettile trovato in questo gioco.", "Impossibile trovare il riavvio di questo gioco.", "Aiuto!", "Premi {key} per volare dal tuo amico", "Pronti ({key})", "{who} ha salvato {whom}"),
  "pt-BR": row("Juntos", "Tiros compartilhados", "Bolha de resgate", "Quicar nos amigos", "Marcas de morte", "Bolha", "Pronto", "Esmaecer amigos próximos", "Sons", "Clique no jogo para sinalizar um ponto.", "Mortes", "Resgates", "Nenhuma bala encontrada neste jogo.", "Não foi possível encontrar o reinício deste jogo.", "Socorro!", "Aperte {key} para voar até seu amigo", "Prontos ({key})", "{who} resgatou {whom}"),
  pl: row("Razem", "Wspólne strzały", "Bańka ratunkowa", "Odbijanie od przyjaciół", "Znaczniki śmierci", "Bańka", "Gotowość", "Wygaszaj bliskich przyjaciół", "Dźwięki", "Kliknij w grę, aby oznaczyć miejsce.", "Śmierci", "Ratunki", "W tej grze nie znaleziono pocisku.", "Nie znaleziono restartu tej gry.", "Pomocy!", "Naciśnij {key}, aby polecieć do przyjaciela", "Gotowi ({key})", "{who} ratuje: {whom}"),
  ru: row("Вместе", "Общие выстрелы", "Спасательный пузырь", "Прыжок от друзей", "Метки смертей", "Пузырь", "Готов", "Приглушать друзей рядом", "Звуки", "Щёлкните по игре, чтобы отметить место.", "Смерти", "Спасения", "В этой игре не найдена пуля.", "Не удалось найти перезапуск этой игры.", "Спасите!", "Нажмите {key}, чтобы лететь к другу", "Готовы ({key})", "{who} спасает: {whom}"),
  ja: row("協力プレイ", "弾の共有", "救助バブル", "仲間を踏んでジャンプ", "死亡マーク", "バブル", "準備完了", "近くの仲間を薄くする", "効果音", "ゲーム画面をクリックして場所を知らせる。", "死亡", "救助", "このゲームには弾が見つかりません。", "このゲームの再開方法が見つかりません。", "たすけて！", "{key}で仲間のところへ飛ぶ", "準備完了（{key}）", "{who}が{whom}を救助した"),
  ko: row("함께하기", "총알 공유", "구조 방울", "친구 밟고 점프", "사망 표시", "방울", "준비", "가까운 친구 흐리게", "효과음", "게임 화면을 클릭해 위치를 알려요.", "사망", "구조", "이 게임에서 총알을 찾지 못했어요.", "이 게임의 재시작 방법을 찾지 못했어요.", "도와줘!", "{key} 키를 눌러 친구에게 날아가기", "준비 ({key})", "{who} 님이 {whom} 님을 구했어요"),
  "zh-CN": row("合作", "共享子弹", "救援泡泡", "踩队友弹跳", "死亡标记", "泡泡", "准备", "靠近时淡化队友", "音效", "点击游戏画面标记位置。", "死亡", "救援", "这个游戏里没有找到子弹。", "找不到这个游戏的重开方式。", "救我！", "按 {key} 飞向队友", "准备（{key}）", "{who} 救了 {whom}"),
};

export function coopText(language: Language): CoopText {
  return TEXT[language] ?? TEXT.en!;
}
