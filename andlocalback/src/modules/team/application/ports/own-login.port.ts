/* El acceso de quien tiene la sesión: solo el suyo, nunca el de otro. */
export interface OwnLogin {
  passwordMatches(userId: string, password: string): Promise<boolean>;
  /* El cambio y su aviso de seguridad van en la misma transacción. */
  changeEmail(userId: string, email: string): Promise<void>;
}

export const OWN_LOGIN = Symbol("OWN_LOGIN");
