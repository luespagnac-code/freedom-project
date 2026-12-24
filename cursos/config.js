// Datos del proyecto de Firebase (Configuración del proyecto > General > Tus apps).
// Son públicos por diseño: los permisos los controla firestore.rules.
// Si firebase está vacío, la plataforma abre en modo demo.
const CONFIG = {
  firebase: null, // { apiKey: '...', authDomain: '...', projectId: '...', appId: '...' }
  adminUid: '', // El mismo UID que va en firestore.rules
};
