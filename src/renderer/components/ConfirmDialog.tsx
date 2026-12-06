import React from "react";
import { AlertTriangle, Info, CheckCircle, XCircle } from "lucide-react";

interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  type?: "danger" | "warning" | "info" | "success";
  icon?: React.ReactNode;
}

export function ConfirmDialog({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmText = "Confirm",
  cancelText = "Cancel",
  type = "warning",
  icon,
}: ConfirmDialogProps) {
  if (!isOpen) return null;

  const getTypeStyles = () => {
    switch (type) {
      case "danger":
        return {
          iconBg: "bg-red-500/10 border border-red-500/20 rounded-lg",
          iconColor: "text-red-500",
          titleColor: "text-red-500",
          buttonBg:
            "bg-red-600 hover:bg-red-700 rounded-md",
        };
      case "warning":
        return {
          iconBg: "bg-amber-500/10 border border-amber-500/20 rounded-lg",
          iconColor: "text-amber-500",
          titleColor: "text-amber-500",
          buttonBg:
            "bg-amber-600 hover:bg-amber-700 rounded-md",
        };
      case "success":
        return {
          iconBg: "bg-green-500/10 border border-green-500/20 rounded-lg",
          iconColor: "text-green-500",
          titleColor: "text-green-500",
          buttonBg:
            "bg-green-600 hover:bg-green-700 rounded-md",
        };
      case "info":
      default:
        return {
          iconBg: "bg-primary/10 border border-border rounded-lg",
          iconColor: "text-primary",
          titleColor: "text-primary",
          buttonBg:
            "bg-primary hover:bg-primary/90 rounded-md",
        };
    }
  };

  const getDefaultIcon = () => {
    switch (type) {
      case "danger":
        return <XCircle size={32} />;
      case "warning":
        return <AlertTriangle size={32} />;
      case "success":
        return <CheckCircle size={32} />;
      case "info":
      default:
        return <Info size={32} />;
    }
  };

  const styles = getTypeStyles();

  return (
    <div
      className="fixed inset-0 bg-black/60 flex items-center justify-center z-[10001] animate-fadeIn"
      onClick={onClose}
    >
      <div
        className="bg-card border border-primary/30 rounded-lg shadow-lg p-8 max-w-md w-full mx-4 animate-slideInRight"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-col items-center text-center">
          <div
            className={`w-20 h-20 ${styles.iconBg} shadow-lg flex items-center justify-center mb-6 ${styles.iconColor}`}
          >
            {icon || getDefaultIcon()}
          </div>
          <h3 className={`text-2xl font-bold mb-3 ${styles.titleColor}`}>{title}</h3>
          <p className="text-sm text-muted-foreground mb-8 leading-relaxed">{message}</p>
          <div className="flex gap-3 w-full">
            <button
              onClick={onClose}
              className="flex-1 px-5 py-3 bg-secondary text-secondary-foreground rounded-lg hover:bg-secondary/80 transition-all font-semibold border border-border hover:border-primary/30 "
            >
              {cancelText}
            </button>
            <button
              onClick={() => {
                onConfirm();
                onClose();
              }}
              className={`flex-1 px-5 py-3 text-white transition-all font-semibold ${styles.buttonBg}`}
            >
              {confirmText}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface ToastProps {
  isOpen: boolean;
  onClose: () => void;
  message: string;
  type?: "success" | "error" | "info";
  duration?: number;
}

export function Toast({ isOpen, onClose, message, type = "info", duration = 3000 }: ToastProps) {
  React.useEffect(() => {
    if (isOpen && duration > 0) {
      const timer = setTimeout(onClose, duration);
      return () => clearTimeout(timer);
    }
  }, [isOpen, duration, onClose]);

  if (!isOpen) return null;

  const getTypeStyles = () => {
    switch (type) {
      case "success":
        return "bg-green-500/90 text-white border-green-600";
      case "error":
        return "bg-red-500/90 text-white border-red-600";
      case "info":
      default:
        return "bg-blue-500/90 text-white border-blue-600";
    }
  };

  const getIcon = () => {
    switch (type) {
      case "success":
        return <CheckCircle size={20} />;
      case "error":
        return <XCircle size={20} />;
      case "info":
      default:
        return <Info size={20} />;
    }
  };

  return (
    <div className="fixed top-4 right-4 z-[10002] animate-in slide-in-from-top-2 duration-300">
      <div
        className={`flex items-center gap-3 px-4 py-3 rounded-lg shadow-lg border ${getTypeStyles()} min-w-[300px]`}
      >
        {getIcon()}
        <span className="flex-1 font-medium">{message}</span>
        <button onClick={onClose} className="hover:bg-white/20 rounded p-1 transition-colors">
          <XCircle size={16} />
        </button>
      </div>
    </div>
  );
}
