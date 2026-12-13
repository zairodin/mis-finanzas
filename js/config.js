// Conexión con Supabase (cuentas y sincronización).
// La "publishable / anon key" está pensada para ir en el código de la página: es pública.
// La seguridad la dan las reglas (RLS) de la base de datos: cada usuario solo puede leer y escribir lo suyo.
// Si se dejan vacías, la app funciona solo en este dispositivo, sin cuentas.
export const SUPABASE_URL = 'https://othkoovtvcnvttfvlree.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_HtYJ8I2cg0fjRaS0mk2kqA_2oEFGTOo';

// Registro de cuentas nuevas. Debe coincidir con "Allow new users to sign up" en Supabase.
// Para invitar a más personas: activarlo allá y poner true aquí.
export const ALLOW_SIGNUP = false;
