import { Router, type Request, type RequestHandler, type Response } from "express";
import { getAccountAvatar, getAccountProfile, updateAccountProfile } from "../controllers/account-profile.controller";
import { changePassword, login, logout, me, session, refresh } from "../controllers/auth.controller";
import { loginOptions, ssoCallback, startSso } from "../controllers/sso.controller";
import { authenticateCredentialSession, authenticateToken } from "../middleware/auth.middleware";
import { changePasswordRateLimit, loginIpRateLimit, loginRateLimit, refreshRateLimit, ssoRateLimit } from "../middleware/rate-limit.middleware";

const router = Router();

const handleProfile = (handler: (req: Request, res: Response) => Promise<void>): RequestHandler =>
  (req, res, next) => {
    void handler(req, res).catch(() => next(new Error("Account profile operation failed")));
  };

router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

router.post("/login", loginIpRateLimit, loginRateLimit, login);
router.get("/login-options", loginOptions);
router.get("/sso/start", ssoRateLimit, startSso);
router.get("/sso/callback", ssoRateLimit, ssoCallback);
router.post("/logout", logout);
router.get("/session", session);
router.get("/me", authenticateCredentialSession, me);
router.get("/profile", authenticateToken, handleProfile(getAccountProfile));
router.patch("/profile", authenticateToken, handleProfile(updateAccountProfile));
router.get("/profile/avatar/:userId", authenticateToken, handleProfile(getAccountAvatar));
router.post("/change-password", authenticateCredentialSession, changePasswordRateLimit, changePassword);
router.post("/refresh", refreshRateLimit, refresh);

export default router;
