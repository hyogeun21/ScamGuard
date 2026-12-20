import React, { useEffect, useRef, useState } from "react";

export function useResource(key, load) {
  const [version, setVersion] = useState(0),
    [entry, setEntry] = useState({});
  const request = useRef(null);
  useEffect(() => {
    let live = true;
    if (request.current?.key !== key || request.current.version !== version)
      request.current = { key, version, promise: Promise.resolve().then(load) };
    request.current.promise.then(
      (data) => {
        if (live) setEntry({ key, version, data });
      },
      (error) => {
        if (live) setEntry({ key, version, error: error.message });
      },
    );
    return () => {
      live = false;
    };
  }, [key, version]);
  return {
    ...(entry.key === key && entry.version === version ? entry : {}),
    retry: () => setVersion((v) => v + 1),
  };
}
export function Status({ resource }) {
  if (resource.error)
    return (
      <p role="alert">
        {resource.error} <button onClick={resource.retry}>다시 조회</button>
      </p>
    );
  return resource.data == null ? <p role="status">자료를 불러오는 중…</p> : null;
}
