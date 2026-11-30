import type { ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { DoctorLayout, PatientLayout } from "./components/Layout";
import { Spinner } from "./components/ui";
import type { Role } from "./lib/api";
import { useAuth } from "./lib/auth";
import AuthPage from "./pages/AuthPage";
import ReportPage from "./pages/ReportPage";
import Queue from "./pages/doctor/Queue";
import Patients from "./pages/doctor/Patients";
import PatientDetail from "./pages/doctor/PatientDetail";
import Review from "./pages/doctor/Review";
import PatientHome from "./pages/patient/PatientHome";
import PatientStudy from "./pages/patient/PatientStudy";

const home = (role?: Role) => (role === "doctor" ? "/doctor/queue" : "/me");

function Guard({ role, children }: { role?: Role; children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <Spinner />;
  if (!user) return <Navigate to="/login" replace />;
  if (role && user.role !== role) return <Navigate to={home(user.role)} replace />;
  return <>{children}</>;
}

export default function App() {
  const { user, loading } = useAuth();
  if (loading) return <Spinner />;
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to={home(user.role)} replace /> : <AuthPage />} />
      <Route path="/register" element={user ? <Navigate to={home(user.role)} replace /> : <AuthPage register />} />

      <Route element={<Guard role="doctor"><DoctorLayout /></Guard>}>
        <Route path="/doctor/queue" element={<Queue />} />
        <Route path="/doctor/patients" element={<Patients />} />
        <Route path="/doctor/patients/:id" element={<PatientDetail />} />
        <Route path="/doctor/studies/:id" element={<Review />} />
      </Route>

      <Route element={<Guard role="patient"><PatientLayout /></Guard>}>
        <Route path="/me" element={<PatientHome />} />
        <Route path="/me/studies/:id" element={<PatientStudy />} />
      </Route>

      <Route path="/report/:id" element={<Guard><ReportPage /></Guard>} />
      <Route path="*" element={<Navigate to={user ? home(user.role) : "/login"} replace />} />
    </Routes>
  );
}
