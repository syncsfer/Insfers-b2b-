import { Check } from 'lucide-react';

export function StepIndicator({ currentStep, steps }: { currentStep: number; steps: string[] }) {
  return (
    <div className="flex items-center justify-center gap-2 mb-6">
      {steps.map((label, i) => (
        <div key={label} className="flex items-center gap-2">
          <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
            i < currentStep ? 'bg-green-500 text-white' :
            i === currentStep ? 'bg-blue-600 text-white' :
            'bg-gray-200 text-gray-500'
          }`}>
            {i < currentStep ? <Check size={14} /> : i + 1}
          </div>
          <span className={`text-xs font-medium hidden sm:inline ${
            i === currentStep ? 'text-blue-600' : i < currentStep ? 'text-green-600' : 'text-gray-400'
          }`}>
            {label}
          </span>
          {i < steps.length - 1 && <div className="w-8 h-0.5 bg-gray-200 mx-1" />}
        </div>
      ))}
    </div>
  );
}
