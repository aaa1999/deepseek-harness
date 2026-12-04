/** `sessionNodes` namespace dictionaries. */

/** Simplified Chinese dictionary (the key-set source of truth). */
export const zh = {
  'turn.save': '保存该轮为节点',
  'turn.saved': '已保存该轮',
  'hero.label': '从节点新建',
  'hero.selectLabel': '从已存节点新建会话',
  'dock.titlePlaceholder': '节点标题',
  'dock.save': '保存',
  'dock.nodesLabel': '已存节点',
  'dock.none': '暂无节点',
  'dock.fork': '从此节点新建会话',
  'dock.delete': '删除节点',
  'section.title': '保存的节点',
  'section.empty': '暂无节点',
  'section.fork': '从节点新建会话',
  'section.rename': '重命名节点',
  'section.delete': '删除节点',
} satisfies Record<string, string>

/** The sessionNodes namespace key union. */
export type SessionNodesKey = keyof typeof zh

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Session-node surfaces: the sidebar section, the per-turn pin, the New Session picker, and the composer dock. */
    sessionNodes: SessionNodesKey
  }
}

/** English dictionary, checked complete against the zh key set. */
export const en: Record<SessionNodesKey, string> = {
  'turn.save': 'Save this turn as a node',
  'turn.saved': 'Turn saved',
  'hero.label': 'From a node',
  'hero.selectLabel': 'New session from a saved node',
  'dock.titlePlaceholder': 'Node title',
  'dock.save': 'Save',
  'dock.nodesLabel': 'Saved nodes',
  'dock.none': 'No nodes yet',
  'dock.fork': 'Fork a new session from this node',
  'dock.delete': 'Delete node',
  'section.title': 'Saved nodes',
  'section.empty': 'No saved nodes yet',
  'section.fork': 'Fork a new session from this node',
  'section.rename': 'Rename node',
  'section.delete': 'Delete node',
}

/** Japanese copy, checked against the English keys. */
export const ja = {
  'turn.save': 'このターンをノードとして保存',
  'turn.saved': '保存しました',
  'hero.label': 'ノードから',
  'hero.selectLabel': '保存したノードから新しいセッション',
  'dock.titlePlaceholder': 'ノードのタイトル',
  'dock.save': '保存',
  'dock.nodesLabel': '保存したノード',
  'dock.none': 'まだノードがありません',
  'dock.fork': 'このノードから新しいセッションをフォーク',
  'dock.delete': 'ノードを削除',
  'section.title': '保存したノード',
  'section.empty': 'まだ保存したノードはありません',
  'section.fork': 'このノードから新しいセッションをフォーク',
  'section.rename': 'ノードの名前を変更',
  'section.delete': 'ノードを削除',
} satisfies Record<keyof typeof en, string>

/** Spanish copy, checked against the English keys. */
export const es = {
  'turn.save': 'Guardar este turno como nodo',
  'turn.saved': 'Turno guardado',
  'hero.label': 'Desde un nodo',
  'hero.selectLabel': 'Nueva sesión desde un nodo guardado',
  'dock.titlePlaceholder': 'Título del nodo',
  'dock.save': 'Guardar',
  'dock.nodesLabel': 'Nodos guardados',
  'dock.none': 'Aún no hay nodos',
  'dock.fork': 'Bifurcar una nueva sesión desde este nodo',
  'dock.delete': 'Eliminar nodo',
  'section.title': 'Nodos guardados',
  'section.empty': 'Aún no hay nodos guardados',
  'section.fork': 'Bifurcar una nueva sesión desde este nodo',
  'section.rename': 'Renombrar nodo',
  'section.delete': 'Eliminar nodo',
} satisfies Record<keyof typeof en, string>

/** French copy, checked against the English keys. */
export const fr = {
  'turn.save': 'Enregistrer ce tour comme nœud',
  'turn.saved': 'Tour enregistré',
  'hero.label': 'Depuis un nœud',
  'hero.selectLabel': 'Nouvelle session depuis un nœud enregistré',
  'dock.titlePlaceholder': 'Titre du nœud',
  'dock.save': 'Enregistrer',
  'dock.nodesLabel': 'Nœuds enregistrés',
  'dock.none': 'Aucun nœud pour l\'instant',
  'dock.fork': 'Créer une nouvelle session depuis ce nœud',
  'dock.delete': 'Supprimer le nœud',
  'section.title': 'Nœuds enregistrés',
  'section.empty': 'Aucun nœud enregistré pour l\'instant',
  'section.fork': 'Créer une nouvelle session depuis ce nœud',
  'section.rename': 'Renommer le nœud',
  'section.delete': 'Supprimer le nœud',
} satisfies Record<keyof typeof en, string>

/** German copy, checked against the English keys. */
export const de = {
  'turn.save': 'Diesen Zug als Knoten speichern',
  'turn.saved': 'Zug gespeichert',
  'hero.label': 'Von einem Knoten',
  'hero.selectLabel': 'Neue Sitzung aus einem gespeicherten Knoten',
  'dock.titlePlaceholder': 'Knotentitel',
  'dock.save': 'Speichern',
  'dock.nodesLabel': 'Gespeicherte Knoten',
  'dock.none': 'Noch keine Knoten',
  'dock.fork': 'Neue Sitzung von diesem Knoten abzweigen',
  'dock.delete': 'Knoten löschen',
  'section.title': 'Gespeicherte Knoten',
  'section.empty': 'Noch keine gespeicherten Knoten',
  'section.fork': 'Neue Sitzung von diesem Knoten abzweigen',
  'section.rename': 'Knoten umbenennen',
  'section.delete': 'Knoten löschen',
} satisfies Record<keyof typeof en, string>

/** Russian copy, checked against the English keys. */
export const ru = {
  'turn.save': 'Сохранить этот ход как узел',
  'turn.saved': 'Ход сохранён',
  'hero.label': 'Из узла',
  'hero.selectLabel': 'Новая сессия из сохранённого узла',
  'dock.titlePlaceholder': 'Название узла',
  'dock.save': 'Сохранить',
  'dock.nodesLabel': 'Сохранённые узлы',
  'dock.none': 'Узлов пока нет',
  'dock.fork': 'Ответвить новую сессию от этого узла',
  'dock.delete': 'Удалить узел',
  'section.title': 'Сохранённые узлы',
  'section.empty': 'Сохранённых узлов пока нет',
  'section.fork': 'Ответвить новую сессию от этого узла',
  'section.rename': 'Переименовать узел',
  'section.delete': 'Удалить узел',
} satisfies Record<keyof typeof en, string>

/** Portuguese copy, checked against the English keys. */
export const pt = {
  'turn.save': 'Salvar este turno como nó',
  'turn.saved': 'Turno salvo',
  'hero.label': 'A partir de um nó',
  'hero.selectLabel': 'Nova sessão a partir de um nó salvo',
  'dock.titlePlaceholder': 'Título do nó',
  'dock.save': 'Salvar',
  'dock.nodesLabel': 'Nós salvos',
  'dock.none': 'Ainda não há nós',
  'dock.fork': 'Bifurcar uma nova sessão a partir deste nó',
  'dock.delete': 'Excluir nó',
  'section.title': 'Nós salvos',
  'section.empty': 'Ainda não há nós salvos',
  'section.fork': 'Bifurcar uma nova sessão a partir deste nó',
  'section.rename': 'Renomear nó',
  'section.delete': 'Excluir nó',
} satisfies Record<keyof typeof en, string>
