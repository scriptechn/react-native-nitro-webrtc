package com.margelo.nitro.webrtc

import com.margelo.nitro.core.Promise
import java.util.concurrent.Executor

internal fun <T> Executor.submitPromise(block: () -> T): Promise<T> {
  val promise = Promise<T>()
  try {
    execute {
      try {
        promise.resolve(block())
      } catch (error: Throwable) {
        promise.reject(error)
      }
    }
  } catch (error: Throwable) {
    promise.reject(error)
  }
  return promise
}
