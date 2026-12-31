import React, { useRef, useState } from "react";
import HeaderLogo from "../../components/utils/HeaderLogo";
import AuthFooter from "../../components/utils/AuthFooter";
import { images } from "../../assets/assets";
import { FaRegEye, FaRegEyeSlash } from "react-icons/fa";
import { Link, useLocation, useNavigate } from "react-router-dom";
import GoogleAuthButton from "../../components/auth/GoogleAuthButton";
import toast from "react-hot-toast";
import {
  useLoginUserMutation,
  useGoogleLoginMutation,
  useStaffLoginCodeMutation,
} from "../../redux/services/api";
import { applyLoginSession } from "../../utils/tokenManager.js";
import { Spinner } from "../../components/ui/Loading";
import SEO from "../../components/common/SEO";

// Check if Google OAuth is configured
const hasGoogleClientId = !!import.meta.env.VITE_GOOGLE_CLIENT_ID;

const Login = () => {
  const [showPassword, setShowPassword] = useState(false);
  const [data, setData] = useState({
    email: "",
    password: "",
    rememberMe: true,
  });

  const navigate = useNavigate();
  const { state } = useLocation();
  const reviewListing = typeof state?.reviewListing === "string" && /^[a-f0-9]{24}$/i.test(state.reviewListing)
    ? state.reviewListing : null;
  const [loginUser, { isLoading }] = useLoginUserMutation();
  const [googleLogin] = useGoogleLoginMutation();
  const [checkStaffCode, { isLoading: checkingCode }] = useStaffLoginCodeMutation();
  const googleRequest = useRef(false);
  const [googleError, setGoogleError] = useState("");
  const [loginError, setLoginError] = useState("");
  const [staffStep, setStaffStep] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoginError("");

    if (!data.email || !data.password) {
      toast.error("All fields are required");
      return;
    }

    try {
      const res = await loginUser({
        email: data.email,
        password: data.password,
        rememberMe: !!data.rememberMe,
      }).unwrap();

      if (!res) {
        throw new Error("Empty response from server");
      }
      if (res.data?.codeRequired) return setStaffStep({ challenge: res.data.challenge, code: "" });

      // Validate response structure
      if (!res || (!res.token && !res.data?.token)) {
        throw new Error("Invalid response from server. Missing token.");
      }

      if (!res.user && !res.data?.user) {
        throw new Error("Invalid response from server. Missing user data.");
      }

      // Store tokens using utility functions for consistency
      const token = res.token || res.accessToken || res.data?.token;
      const user = res.user || res.data?.user;

      if (!token || !user) {
        throw new Error("Failed to extract login credentials from response.");
      }

      // Persist session + reset RTK caches so getMe/Navbar show this user, not previous account
      applyLoginSession(token, user);
      if (state?.inspectionBooking === true) return navigate("/car-inspection", { replace: true });
      if (reviewListing) return navigate(`/cars/${reviewListing}#vehicle-reviews`, { replace: true });

      toast.success("Login successful");

      // Small delay to allow state updates
      setTimeout(() => {
        // Redirect based on user role - be strict about admin checks
        const userRole = user?.role?.toLowerCase()?.trim();

        // Redirect based on user role - be conservative about admin redirects
        // Only redirect to admin if role is explicitly "admin" (AdminRoute will handle final check)
        if (userRole === "admin") {
          // Check if user object has admin-related properties (indicating real admin)
          // If unsure, let AdminRoute handle the check
          if (
            "adminRole" in user ||
            "roleId" in user ||
            user?.status === "active"
          ) {
            navigate("/admin/dashboard");
          } else {
            // Role is "admin" but missing admin properties - redirect to home for safety
            navigate("/");
          }
        } else if (userRole === "dealer") {
          navigate("/dealer/dashboard");
        } else if (userRole === "individual") {
          // Individual users go to home page, not seller dashboard
          navigate("/");
        } else {
          // Default: redirect to home page
          navigate("/");
        }
      }, 100);
    } catch (err) {
      console.error("Login error", err);
      const errorMessage =
        err?.data?.message || err?.message || "Login failed. Please try again.";
      setLoginError(errorMessage);
      toast.error(errorMessage);
    }
  };

  /** Staff only: the code from their email. */
  const handleStaffCode = async (event) => {
    event.preventDefault();
    setLoginError("");
    try {
      const res = await checkStaffCode({ challenge: staffStep.challenge, code: staffStep.code.trim() }).unwrap();
      applyLoginSession(res.token, res.user);
      navigate("/admin/dashboard");
    } catch (err) {
      setLoginError(err?.data?.message || "The code could not be checked. Please try again.");
    }
  };

  const handleGoogleLoginSuccess = async (credentialResponse) => {
    if (googleRequest.current) return;
    googleRequest.current = true;
    setGoogleError("");
    try {
      const idToken = credentialResponse?.credential;
      const googleAccessToken = credentialResponse?.accessToken;
      if (!idToken && !googleAccessToken) {
        throw new Error("No credential received from Google");
      }

      const res = await googleLogin(
        idToken ? idToken : { token: googleAccessToken, tokenType: "access" },
      ).unwrap();

      if (res?.data?.codeRequired) return setStaffStep({ challenge: res.data.challenge, code: "" });
      // Check response structure - handle both transformed and raw responses
      const responseToken = res?.token || res?.accessToken || res?.data?.token;
      const responseUser = res?.user || res?.data?.user;

      if (!responseToken || !responseUser) {
        throw new Error("Invalid response from server. Please try again.");
      }

      applyLoginSession(responseToken, responseUser);
      if (state?.inspectionBooking === true) return navigate("/car-inspection", { replace: true });
      if (reviewListing) return navigate(`/cars/${reviewListing}#vehicle-reviews`, { replace: true });

      toast.success("Google login successful");

      // Small delay to allow state updates
      setTimeout(() => {
        // Redirect based on user role - be strict about admin checks
        const userRole = responseUser?.role?.toLowerCase()?.trim();

        // Redirect based on user role - be conservative about admin redirects
        // Only redirect to admin if role is explicitly "admin" (AdminRoute will handle final check)
        if (userRole === "admin") {
          // Check if user object has admin-related properties (indicating real admin)
          // If unsure, let AdminRoute handle the check
          if (
            "adminRole" in responseUser ||
            "roleId" in responseUser ||
            responseUser?.status === "active"
          ) {
            navigate("/admin/dashboard");
          } else {
            // Role is "admin" but missing admin properties - redirect to home for safety
            navigate("/");
          }
        } else if (userRole === "dealer") {
          navigate("/dealer/dashboard");
        } else if (userRole === "individual") {
          // Individual users go to home page, not seller dashboard
          navigate("/");
        } else {
          // Default: redirect to home page
          navigate("/");
        }
      }, 100);
    } catch (err) {
      const detail = err?.data?.message || err?.data?.error || err?.error || err?.message;
      const message = typeof detail === "string" ? detail : "Google sign-in failed. Please try again.";
      setGoogleError(message);
    } finally {
      googleRequest.current = false;
    }
  };

  return (
    <>
      <SEO
        title="Login | Sello.pk"
        description="Login to your Sello.pk account to buy and sell cars in Pakistan. Access your dashboard, manage listings, and connect with buyers."
        canonical="https://sello.pk/login"
      />
      <div className="flex min-h-dvh flex-col bg-gray-50 pt-16 md:flex-row md:pt-0">
        {/* Orange Header */}
        <HeaderLogo />

        {/* Main Content - White Panel */}
        <div className="flex-1 flex items-center justify-center px-4 py-8">
          <div className="w-full max-w-md bg-white rounded-lg shadow-lg p-6 md:p-8">
            {/* User Icon */}
            <div className="flex justify-center mb-4">
              <div className="w-16 h-16 rounded-full bg-gray-200 flex items-center justify-center">
                <img
                  className="w-10 h-10"
                  src={images?.userIcon || "/user-icon.png"}
                  alt="userIcon"
                  onError={(e) => {
                    e.target.onerror = null;
                    e.target.src = "/user-icon.png";
                  }}
                />
              </div>
            </div>

            {/* Title */}
            <h1 className="text-3xl md:text-4xl font-bold text-center mb-2">
              Welcome Back
            </h1>
            <p className="text-slate-600 text-center mb-8">Sign in to continue to your account</p>
            <p className="text-gray-500 text-center mb-6">
              Please enter your details.
            </p>

            {staffStep ? <form onSubmit={handleStaffCode} className="w-full space-y-4">
              <p className="text-sm text-gray-700">We emailed a six-digit code to your staff address. It works for 10 minutes.</p>
              <label className="block text-sm font-medium text-gray-700">Code
                <input autoFocus required inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={staffStep.code}
                  onChange={(event) => setStaffStep({ ...staffStep, code: event.target.value })}
                  className="mt-1 w-full rounded border border-gray-300 px-3 py-2 text-lg tracking-widest focus:outline-none focus:ring-2 focus:ring-primary-500" /></label>
              {loginError && <p role="alert" className="text-sm text-red-700">{loginError}</p>}
              <button type="submit" disabled={checkingCode} className="min-h-11 w-full rounded bg-primary-500 px-4 font-semibold text-[#0B1736] disabled:opacity-50">{checkingCode ? "Checking…" : "Sign in"}</button>
              <button type="button" className="min-h-11 w-full text-sm underline" onClick={() => { setStaffStep(null); setLoginError(""); }}>Back to sign in</button>
            </form> : <form onSubmit={handleSubmit} className="w-full">
              {/* Email Field */}
              <div className="mb-4">
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Email
                </label>
                <input
                  value={data.email}
                  onChange={(e) => setData({ ...data, email: e.target.value })}
                  className="w-full py-2 px-3 border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-primary-500 text-lg"
                  type="email"
                  placeholder="Enter your email"
                />
              </div>

              {/* Password Field */}
              <div className="mb-4">
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Password
                </label>
                <div className="relative">
                  <input
                    value={data.password}
                    onChange={(e) =>
                      setData({ ...data, password: e.target.value })
                    }
                    className="w-full py-2 px-3 border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-primary-500 text-lg pr-10"
                    type={showPassword ? "text" : "password"}
                    placeholder="Enter your password"
                  />
                  <button
                    type="button"
                    className="absolute inset-y-0 right-0 flex items-center pr-3"
                    onClick={() => setShowPassword(!showPassword)}
                  >
                    {showPassword ? <FaRegEye /> : <FaRegEyeSlash />}
                  </button>
                </div>
              </div>

              {/* Checkbox and Links */}
              <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-gray-300 text-primary-500 focus:ring-primary-500"
                    checked={data.rememberMe}
                    onChange={(e) =>
                      setData({ ...data, rememberMe: e.target.checked })
                    }
                  />
                  <span className="text-sm text-gray-700">
                    Remember for 30 days
                  </span>
                </label>
                <Link
                  to={"/forgot-password"}
                  className="text-sm text-primary-500 hover:underline"
                >
                  Forgot Password
                </Link>
              </div>

              {/* Sign In Button */}
              <button
                type="submit"
                className="w-full h-12 bg-primary-500 text-white font-semibold rounded hover:opacity-90 transition-colors mb-4"
                disabled={isLoading}
              >
                {isLoading ? "Signing In..." : "Sign In"}
              </button>
              {loginError && <p role="alert" className="mb-4 text-sm text-red-700">{loginError}</p>}

              {/* Divider */}
              <div className="relative mb-4">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-gray-300"></div>
                </div>
                <div className="relative flex justify-center text-sm">
                  <span className="px-2 bg-white text-gray-500">OR</span>
                </div>
              </div>

              {googleError && <p role="alert" className="mt-3 text-sm text-red-700">{googleError}</p>}
              {/* Google Sign In Button */}
              {hasGoogleClientId && <div className="mb-4 w-full">
                <GoogleAuthButton
                  onSuccess={handleGoogleLoginSuccess}
                  onError={(error) => {
                      // Handle configuration errors gracefully - don't show errors for unconfigured OAuth
                      if (!hasGoogleClientId) {
                        return;
                      }

                      // Handle actual errors when OAuth IS configured
                      if (
                        error?.message?.includes("origin is not allowed") ||
                        error?.message?.includes("GSI_LOGGER")
                      ) {
                        toast.error(
                          "Google Sign-In configuration error. Please use email/password login.",
                        );
                        return;
                      }

                      // Log other errors for debugging (only if configured)
                      console.error("Google OAuth error", error);

                      let errorMsg = "Google login failed. ";

                      if (error?.type === "popup_closed_by_user") {
                        errorMsg = "Login cancelled.";
                      } else if (error?.type === "popup_failed_to_open") {
                        errorMsg =
                          "Popup blocked. Please allow popups for this site.";
                      } else if (
                        error?.type === "idpiframe_initialization_failed"
                      ) {
                        errorMsg =
                          "Google authentication service unavailable. Please use email/password login.";
                      } else {
                        errorMsg +=
                          "Please try again or use email/password login.";
                      }

                      toast.error(errorMsg);
                    }}
                  text="signin_with"
                />
              </div>}

              {/* Sign Up Link */}
              <p className="text-center text-gray-600 text-sm">
                Don&apos;t have an account?{" "}
                <Link
                  to={"/sign-up"}
                  className="text-primary-500 hover:underline font-medium"
                >
                  Sign up now
                </Link>
              </p>
              <p className="text-center text-gray-600 text-sm">
                Want to sell as a business?{" "}
                <Link to="/become-a-dealer" className="text-primary-500 hover:underline font-medium">Become a dealer</Link>
              </p>
            </form>}
          </div>
        </div>
      </div>
    </>
  );
};

export default Login;
