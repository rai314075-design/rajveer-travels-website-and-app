"use client";

import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  onConfirm: () => Promise<void>;
  loading?: boolean;
  toastSuccess?: string;
  toastError?: string;
}

export default function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  onConfirm,
  loading = false,
  toastSuccess = "Deleted successfully",
  toastError = "Failed to delete",
}: ConfirmDialogProps) {
  const queryClient = useQueryClient();
  const [toastId, setToastId] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: onConfirm,
    onSuccess: () => {
      // Invalidate relevant queries
      queryClient.invalidateQueries({ predicate: () => true });
      if (toastId) {
        toast.dismiss(toastId);
      }
      const newToastId = toast.success(toastSuccess) as string;
      setToastId(newToastId);
      onOpenChange(false);
    },
    onError: (error) => {
      if (toastId) {
        toast.dismiss(toastId);
      }
      const newToastId = toast.error(
        toastError + (error instanceof Error ? ": " + error.message : "")
      ) as string;
      setToastId(newToastId);
    },
  });

  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/80" />
      <AlertDialog.Content className="fixed left-1/2 top-1/2 z-50 grid w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 rounded-lg border border-gray-200 bg-white p-6 text-gray-950 shadow-2xl sm:max-w-md">
        <div className="flex flex-col space-y-2 text-center sm:text-left">
          <AlertDialog.Title className="text-lg font-semibold text-gray-950">{title}</AlertDialog.Title>
          <AlertDialog.Description className="text-sm leading-6 text-gray-600">{description}</AlertDialog.Description>
        </div>
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2">
          <AlertDialog.Cancel
            disabled={loading || mutation.isPending}
            className="flex h-10 w-full rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Cancel
          </AlertDialog.Cancel>
          <button
            type="button"
            className={`
              flex h-10 w-full rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white
              ${loading || mutation.isPending ? "cursor-not-allowed opacity-50" : "hover:bg-red-700"}
            `}
            onClick={() => mutation.mutate()}
            disabled={loading || mutation.isPending}
          >
            {loading || mutation.isPending ? "Deleting..." : "Delete"}
          </button>
        </div>
      </AlertDialog.Content>
    </AlertDialog.Root>
  );
}
