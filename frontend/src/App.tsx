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
import PatientAppointments from "./pages/patient/PatientAppointments";
import PatientMedicines from "./pages/patient/PatientMedicines";
import PatientRecord from "./pages/patient/PatientRecord";
import { PatientVisit, PatientVisits } from "./pages/patient/PatientVisits";
import PrescriptionPage from "./pages/PrescriptionPage";
import Schedule from "./pages/doctor/Schedule";
import VisitPage from "./pages/doctor/VisitPage";

const home = (role?: Role) => (role === "doctor" ? "/doctor/schedule" : "/me");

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
        <Route path="/doctor/schedule" element={<Schedule />} />
        <Route path="/doctor/queue" element={<Queue />} />
        <Route path="/doctor/visits/:id" element={<VisitPage />} />
        <Route path="/doctor/patients" element={<Patients />} />
        <Route path="/doctor/patients/:id" element={<PatientDetail />} />
        <Route path="/doctor/studies/:id" element={<Review />} />
      </Route>

      <Route element={<Guard role="patient"><PatientLayout /></Guard>}>
        <Route path="/me" element={<PatientHome />} />
        <Route path="/me/studies/:id" element={<PatientStudy />} />
        <Route path="/me/appointments" element={<PatientAppointments />} />
        <Route path="/me/visits" element={<PatientVisits />} />
        <Route path="/me/visits/:id" element={<PatientVisit />} />
        <Route path="/me/medicines" element={<PatientMedicines />} />
        <Route path="/me/record" element={<PatientRecord />} />
      </Route>

      <Route path="/report/:id" element={<Guard><ReportPage /></Guard>} />
      <Route path="/prescriptions/:id" element={<Guard><PrescriptionPage /></Guard>} />
      <Route path="*" element={<Navigate to={user ? home(user.role) : "/login"} replace />} />
    </Routes>
  );
}
