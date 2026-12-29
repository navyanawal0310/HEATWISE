import { lazy, Suspense, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppShell } from "@/components/AppShell";
import { DemoOverlay } from "@/components/DemoOverlay";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { LoadingState } from "@/components/LoadingState";

const LandingPage = lazy(() => import("@/pages/LandingPage"));
const CommandCentrePage = lazy(() => import("@/pages/CommandCentrePage"));
const HeatIntelligencePage = lazy(() => import("@/pages/HeatIntelligencePage"));
const WardExplorerPage = lazy(() => import("@/pages/WardExplorerPage"));
const InterventionLabPage = lazy(() => import("@/pages/InterventionLabPage"));
const BudgetAllocatorPage = lazy(() => import("@/pages/BudgetAllocatorPage"));
const ScientificEvidencePage = lazy(() => import("@/pages/ScientificEvidencePage"));
const VisualDemoPage = lazy(() => import("@/pages/VisualDemoPage"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function AppRoutes() {
  const navigate = useNavigate();
  const [demoStep, setDemoStep] = useState<number | null>(null);

  const startDemo = () => {
    setDemoStep(0);
    navigate("/");
  };

  return (
    <ErrorBoundary fallbackTitle="HEATWISE encountered a rendering issue">
      <Routes>
        <Route
          path="/"
          element={
            <Suspense fallback={<LoadingState label="Initializing The Living City…" />}>
              <LandingPage onStartDemo={startDemo} />
            </Suspense>
          }
        />
        <Route
          path="/visual-demo"
          element={
            <Suspense fallback={<LoadingState label="Preparing visual demonstration…" />}>
              <VisualDemoPage />
            </Suspense>
          }
        />
        <Route
          path="*"
          element={
            <AppShell onStartDemo={startDemo}>
              <ErrorBoundary>
                <Suspense fallback={<LoadingState label="Loading module…" />}>
                  <Routes>
                    <Route path="/command-centre" element={<CommandCentrePage />} />
                    <Route path="/heat-intelligence" element={<HeatIntelligencePage />} />
                    <Route path="/ward-explorer" element={<WardExplorerPage />} />
                    <Route path="/intervention-lab" element={<InterventionLabPage />} />
                    <Route path="/budget-allocator" element={<BudgetAllocatorPage />} />
                    <Route path="/scientific-evidence" element={<ScientificEvidencePage />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                </Suspense>
              </ErrorBoundary>
            </AppShell>
          }
        />
      </Routes>

      {demoStep !== null && (
        <DemoOverlay
          stepIndex={demoStep}
          onStepChange={setDemoStep}
          onClose={() => setDemoStep(null)}
        />
      )}
    </ErrorBoundary>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
